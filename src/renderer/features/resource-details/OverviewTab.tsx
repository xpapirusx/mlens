import { Box, Copy, Cpu, Database, Download, ExternalLink, Eye, EyeOff, FileSliders, FolderTree, Info, Network, Pause, Play, Plug, Settings2, ShieldCheck } from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { StatusPill } from "../../design-system/components/Badge";
import { SegmentBar, type SegmentBarSegment } from "../../design-system/components/SegmentBar";
import { Tooltip } from "../../design-system/components/Tooltip";
import { MiddleEllipsis } from "../../design-system/components/MiddleEllipsis";
import { Menu, MenuItem, MenuLabel } from "../../design-system/components/Menu";
import { api, call, errorText } from "../../lib/api";
import { useCatalogStore, useSettingsSlice } from "../../stores/catalog-store";
import { DETAIL_VIEW_FALLBACK_KEY } from "@shared/detail-views";
import { copyText } from "../../lib/clipboard";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ApiResourceInfo } from "@shared/types";
import { ConditionsList, CopyIconButton, DetailSection, DetailSectionCatalogContext, DetailSectionPrefsContext, KeyValueList, NestedObject, Property, PropertyList, AgeProperty } from "./DetailSections";
import { ContainerLaunchParams } from "./ContainerLaunchParams";
import { PodSecuritySection } from "./PodSecuritySection";
import { formatAge, formatCpu, formatTimestamp, parseCpu, parseMemory } from "../../lib/format";
import { eventFacts } from "../../lib/events";
import { certExpirySeverity, resourceStatus, toneClass } from "../../lib/status";
import { ConditionsTooltip } from "../../lib/columns";
import { formatBytes } from "../../lib/format";
import { cn } from "../../lib/cn";
import { isSuspended } from "../../lib/workload-actions";
import { daysUntil, parseCertificate } from "../../lib/certificate";
import { readJsonPath } from "../../lib/jsonpath";
import { imageWebUrl } from "../../lib/image-url";
import { NodeOverview } from "./NodeOverview";
import { PermissionsSection } from "./PermissionsSection";
import { PolicySection } from "./PolicySection";
import { HelmReleaseOverview } from "./HelmReleaseOverview";
import { useClaimObjects } from "./useDetailsData";
import { ServiceOverview } from "./ServiceOverview";
import { StorageOverview } from "./StorageOverview";
import { NetworkPolicyOverview } from "./NetworkPolicyOverview";
import { IntegrationSummary } from "./IntegrationsOverview";
import {
  RoleBindingRbacSections,
  RoleBindingsSection,
  RoleRbacSections,
  ServiceAccountExtras,
  ServiceAccountRbacSections,
} from "./RbacOverview";
import { tr } from "../../lib/i18n";

type AnyObject = any;

export interface OverviewProps {
  object: AnyObject;
  resource: ApiResourceInfo;
  onNavigate: (kind: string, name: string, namespace?: string, apiVersion?: string) => void;
  onPortForward?: (port: number) => void;
  onQuickPortForward?: (port: number) => void;
  onEditData?: () => void;
  onScale?: () => void;
  onTogglePause?: () => void;
  onToggleSuspend?: () => void;
  onToggleCordon?: () => void;
  /** Re-fetches the drawer's object (used after a Helm rollback). */
  onRefresh?: () => void;
  clusterId: string;
}

function ResourceLink({
  kind,
  name,
  namespace,
  onNavigate,
}: {
  kind: string;
  name?: string;
  namespace?: string;
  onNavigate: OverviewProps["onNavigate"];
}) {
  if (!name) return <>–</>;
  return (
    <span className="group inline-flex min-w-0 max-w-full items-center gap-1">
      <Tooltip content={name} side="bottom" delay={140} wrapperClassName="min-w-0">
        <button
          type="button"
          className="min-w-0 truncate text-accent-text hover:underline"
          onClick={() => onNavigate(kind, name, namespace)}
        >
          {name}
        </button>
      </Tooltip>
      <CopyIconButton text={name} label={`Copy ${kind} name`} />
    </span>
  );
}

/** Status property pill: the shared StatusPill (badge + solid
 * status circle) with the resource's status detail and conditions on hover. */
function ResourceStatusPill({ object, kind }: { object: AnyObject; kind: string }) {
  const status = resourceStatus(object, kind);
  const conditions = (object.status?.conditions ?? []) as Array<Record<string, any>>;
  const badge = <StatusPill tone={status.tone}>{status.text}</StatusPill>;
  if (!status.detail && conditions.length === 0) return badge;
  return (
    <Tooltip
      wrapperClassName="min-w-0"
      content={
        <div className="max-w-xs space-y-1.5">
          <div className="font-medium text-theme-text-primary">{status.text}</div>
          {status.detail ? (
            <div className="whitespace-pre-wrap break-words text-theme-text-secondary">{status.detail}</div>
          ) : null}
          {conditions.length > 0 ? (
            <>
              <div className="pt-0.5 text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-disabled">
                {tr("Conditions")}
              </div>
              <ConditionsTooltip conditions={conditions} />
            </>
          ) : null}
        </div>
      }
    >
      {badge}
    </Tooltip>
  );
}

/**
 * A status split at the top of an Overview section (stacked status bar):
 * a meta label, then the segments with their counts inside. Renders nothing
 * when there is no real split, so a fully healthy workload keeps its quiet
 * property list.
 */
function SplitSummary({
  label,
  segments,
  format,
}: {
  label: string;
  segments: SegmentBarSegment[];
  format?: (value: number) => string;
}) {
  if (segments.filter((segment) => segment.value > 0).length < 2) return null;
  return (
    <div className="mb-3">
      <div className="mb-1 text-[length:var(--type-meta)] text-theme-text-tertiary">{label}</div>
      <SegmentBar segments={segments} format={format} ariaLabel={label} />
    </div>
  );
}

export function OverviewTab(props: OverviewProps) {
  const settings = useSettingsSlice((current) => ({
    overviewSectionPrefs: current?.overviewSectionPrefs,
    overviewSectionCatalog: current?.overviewSectionCatalog,
  }));
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const kindKey = `${props.resource.apiVersion}|${props.resource.kind}`;
  const overviewPrefs =
    settings?.overviewSectionPrefs?.[kindKey] ??
    settings?.overviewSectionPrefs?.[DETAIL_VIEW_FALLBACK_KEY] ??
    null;
  // Complete a saved partial order with the sections this kind actually
  // renders, so an unlisted section does not jump to the top of the flex.
  const catalog = settings?.overviewSectionCatalog?.[kindKey] ?? [];
  const effectiveOverviewPrefs = overviewPrefs
    ? {
        ...overviewPrefs,
        order: [...new Set([...(overviewPrefs.order ?? []), ...catalog.map((entry) => entry.id)])],
      }
    : null;

  // Record the sections this kind actually renders, so Settings → Resource
  // views can show the right list (Overview layouts differ per kind). Batch a
  // first render into one settings write instead of one per section.
  const pendingSections = useRef(new Map<string, { id: string; label: string }>());
  const flushTimer = useRef<number | null>(null);
  const onSectionSeen = useCallback(
    (section: { id: string; label: string }) => {
      const catalog = useCatalogStore.getState().settings?.overviewSectionCatalog?.[kindKey] ?? [];
      if (catalog.some((entry) => entry.id === section.id)) return;
      pendingSections.current.set(section.id, section);
      if (flushTimer.current !== null) return;
      flushTimer.current = window.setTimeout(() => {
        flushTimer.current = null;
        const added = [...pendingSections.current.values()];
        pendingSections.current.clear();
        if (added.length === 0) return;
        const current = useCatalogStore.getState().settings;
        const existing = current?.overviewSectionCatalog?.[kindKey] ?? [];
        const known = new Set(existing.map((entry) => entry.id));
        const next = [...existing, ...added.filter((entry) => !known.has(entry.id))];
        if (next.length === existing.length) return;
        void updateSettings({
          overviewSectionCatalog: {
            ...(current?.overviewSectionCatalog ?? {}),
            [kindKey]: next,
          },
        });
      }, 0);
    },
    [kindKey, updateSettings],
  );

  return (
    <div className="p-3">
      <DetailSectionPrefsContext.Provider value={effectiveOverviewPrefs}>
        <DetailSectionCatalogContext.Provider value={onSectionSeen}>
          {renderOverview(props)}
        </DetailSectionCatalogContext.Provider>
      </DetailSectionPrefsContext.Provider>
    </div>
  );
}

function renderOverview(props: OverviewProps) {
  // CRDs may reuse a built-in kind name (MetalMonk's `Node`); their spec/status
  // is not a Kubernetes node, so they open the generic overview.
  const kind = props.resource.isCrd ? "" : props.resource.kind.toLowerCase();
  switch (kind) {
    case "pod":
      return <PodOverview {...props} />;
    case "deployment":
    case "statefulset":
    case "daemonset":
    case "replicaset":
      return <WorkloadOverview {...props} />;
    case "job":
    case "cronjob":
      return <JobOverview {...props} />;
    case "service":
      return <ServiceOverview {...props} />;
    case "ingress":
      return <IngressOverview {...props} />;
    case "configmap":
    case "secret":
      return <DataOverview {...props} />;
    case "node":
      return <NodeOverview {...props} />;
    case "serviceaccount":
      return <ServiceAccountOverview {...props} />;
    case "helmrelease":
      return <HelmReleaseOverview {...props} />;
    case "role":
    case "clusterrole":
      return <RoleOverview {...props} />;
    case "rolebinding":
    case "clusterrolebinding":
      return <RoleBindingOverview {...props} />;
    case "namespace":
      return <NamespaceOverview {...props} />;
    case "event":
      return <EventOverview {...props} />;
    case "persistentvolumeclaim":
    case "persistentvolume":
    case "storageclass":
      return <StorageOverview {...props} />;
    case "networkpolicy":
      return <NetworkPolicyOverview {...props} />;
    case "customresourcedefinition":
      return <CrdOverview {...props} />;
    case "horizontalpodautoscaler":
      return <HpaOverview {...props} />;
    default:
      return <GenericOverview {...props} />;
  }
}

function EnvReference({
  clusterId,
  namespace,
  kind,
  name,
  keyName,
  prefix,
}: {
  clusterId: string;
  namespace?: string;
  kind: "ConfigMap" | "Secret";
  name?: string;
  keyName?: string;
  prefix?: string;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // A pod can be replaced in the same pane; do not keep a revealed value from
  // the previous object under a new secret/configMap reference.
  useEffect(() => {
    setOpen(false);
    setValue(null);
    setError(null);
    setLoading(false);
  }, [clusterId, namespace, kind, name, keyName, prefix]);

  if (!name) return <span className="text-[length:var(--type-chrome)] text-theme-text-tertiary">–</span>;

  const load = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (value !== null || loading) return;
    setLoading(true);
    try {
      const object = await call(
        api.resources.get({
          clusterId,
          apiVersion: "v1",
          kind,
          namespace,
          name,
        }),
      );
      const data = (object.data ?? {}) as Record<string, string>;
      if (keyName) {
        const raw = data[keyName];
        if (raw === undefined) throw new Error(`Key "${keyName}" not found in ${kind}/${name}`);
        setValue(kind === "Secret" ? decodeSecret(raw) : raw);
      } else {
        const entries = Object.entries(data).map(([key, raw]) => {
          const display = kind === "Secret" ? decodeSecret(raw) : raw;
          return `${prefix ?? ""}${key} = ${display}`;
        });
        setValue(entries.join("\n") || "(empty)");
      }
      setError(null);
    } catch (loadError) {
      setError(errorText(loadError));
    } finally {
      setLoading(false);
    }
  };

  return (
    <span className="min-w-0 max-w-full">
      <span className="inline-flex max-w-full items-center gap-1">
        <span className="badge-sm status-unknown max-w-full truncate font-mono">
          {kind === "Secret" ? "secret" : "configMap"}/{name}
          {keyName ? `[${keyName}]` : ""}
        </span>
        <button
          type="button"
          className="shrink-0 rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary"
          title={`View ${kind === "Secret" ? tr("decoded secret") : tr("value")} without leaving the Pod`}
          onClick={() => void load()}
        >
          {open ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
        </button>
      </span>
      {open ? (
        <div className="mt-1 w-full rounded-md border border-theme-border-subtle bg-theme-base p-2">
          {loading ? (
            <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">{tr("Reading")} {kind}…</span>
          ) : error ? (
            <span className="text-[length:var(--type-meta)] text-status-error">{error}</span>
          ) : (
            <div className="flex items-start gap-2">
              <pre className="max-h-40 min-w-0 flex-1 overflow-auto whitespace-pre-wrap break-all font-mono text-[length:var(--type-chrome)] text-theme-text-primary">
                {value}
              </pre>
              <button
                type="button"
                className="shrink-0 rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary"
                title={tr("Copy value")}
                onClick={() => copyText(value ?? "")}
              >
                <Copy className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      ) : null}
    </span>
  );
}

function decodeSecret(value: string): string {
  try {
    const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return value;
  }
}

function ContainerCard({
  container,
  order,
  init = false,
  ephemeral = false,
  status,
}: {
  container: Record<string, any>;
  order: number;
  init?: boolean;
  ephemeral?: boolean;
  /** Runtime status from a Pod; workload templates have no status. */
  status?: Record<string, any>;
}) {
  const state = status?.state ?? {};
  const stateKey = Object.keys(state)[0] ?? "unknown";
  const stateLabel = status
    ? status.ready
      ? "Ready"
      : stateKey === "waiting"
        ? (state.waiting?.reason ?? "Waiting")
        : stateKey === "terminated"
          ? state.terminated?.exitCode === 0
            ? "Completed"
            : `Exit ${state.terminated?.exitCode ?? "?"}`
          : stateKey === "running"
            ? "Running"
            : stateKey
    : "template";
  const stateTone = status
    ? status.ready || (stateKey === "terminated" && state.terminated?.exitCode === 0)
      ? "success"
      : stateKey === "waiting"
        ? "warning"
        : "error"
    : "unknown";

  return (
    <div
      className={cn(
        "card-inner-lg min-w-0",
        init && "border-l-2 border-l-status-warning",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-theme-border-subtle bg-theme-surface text-theme-text-tertiary">
          <Box className="h-3.5 w-3.5" />
        </span>
        <span className="font-mono text-[length:var(--type-meta)] text-theme-text-disabled">{order + 1}</span>
        <span className="font-mono text-[length:var(--type-body)] font-medium text-theme-text-primary">{container.name}</span>
        {init ? <span className="badge-sm status-warning">{tr("init")}</span> : null}
        {ephemeral ? <span className="badge-sm status-violet">{tr("ephemeral")}</span> : null}
        {status ? (
          <span
            className={`badge-sm ${toneClass(stateTone)}`}
          >
            {stateLabel}
          </span>
        ) : (
          <span className="badge-sm status-unknown">{tr("template")}</span>
        )}
        {status?.restartCount ? (
          <Tooltip
            content={tr("{count} container restarts", { count: status.restartCount })}
            side="bottom"
            delay={140}
          >
            <span className="badge-sm status-unknown">{status.restartCount} {tr("restarts")}</span>
          </Tooltip>
        ) : null}
      </div>
      <div className="mt-2 break-all rounded-md border border-theme-border-subtle bg-theme-surface px-2 py-1 font-mono text-[length:var(--type-chrome)] text-theme-text-secondary">
        {(() => {
          const url = imageWebUrl(container.image);
          return (
            <Menu
              width={250}
              align="start"
              wrapperClassName="w-full min-w-0"
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  className={cn(
                    "w-full text-left text-accent-text hover:underline focus-visible:outline-none",
                    open && "underline",
                  )}
                  title={tr("Image actions — open the registry, copy the reference or pull command")}
                  aria-label={`Image actions for ${container.image}`}
                  aria-haspopup="menu"
                  aria-expanded={open}
                  onClick={toggle}
                >
                  <MiddleEllipsis text={container.image} title={container.image} className="text-left" />
                </button>
              )}
            >
              {({ close }) => (
                <>
                  <MenuLabel>{tr("Image")}</MenuLabel>
                  {url ? (
                    <MenuItem
                      icon={<ExternalLink />}
                      onClick={() => {
                        void api.app.openExternal(url);
                        close();
                      }}
                    >
                      {tr("Open registry page")}
                    </MenuItem>
                  ) : null}
                  <MenuItem
                    icon={<Copy />}
                    onClick={() => {
                      copyText(container.image, "Image reference copied");
                      close();
                    }}
                  >
                    {tr("Copy reference")}
                  </MenuItem>
                  <MenuItem
                    icon={<Download />}
                    onClick={() => {
                      copyText(`docker pull ${container.image}`, "Pull command copied");
                      close();
                    }}
                  >
                    {tr("Copy “docker pull” command")}
                  </MenuItem>
                </>
              )}
            </Menu>
          );
        })()}
      </div>
      <ContainerLaunchParams container={container} />
      <PropertyList className="mt-2">
        <Property
          label="CPU"
          value={`${formatCpu(parseCpu(container.resources?.requests?.cpu))} / ${formatCpu(parseCpu(container.resources?.limits?.cpu))}`}
        />
        <Property
          label="Memory"
          value={`${formatBytes(parseMemory(container.resources?.requests?.memory))} / ${formatBytes(parseMemory(container.resources?.limits?.memory))}`}
        />
        <Property
          label="Ports"
          value={
            container.ports?.length
              ? container.ports
                  .map((port: any) => `${port.containerPort}/${port.protocol ?? "TCP"}`)
                  .join(", ")
              : "–"
          }
        />
        <Property label="Environment" value={`${container.env?.length ?? 0} vars`} />
      </PropertyList>
      {status && (state.waiting?.message || state.terminated?.message) ? (
        <div className="mt-2 rounded border border-status-warning-border bg-status-warning-bg px-2 py-1 text-[length:var(--type-meta)] text-status-warning">
          {state.waiting?.message ?? state.terminated?.message}
        </div>
      ) : null}
    </div>
  );
}

function volumeType(volume: Record<string, any>): string {
  if (volume.configMap) return "ConfigMap";
  if (volume.secret) return "Secret";
  if (volume.persistentVolumeClaim) return "PVC";
  if (volume.projected) return "Projected";
  if (volume.emptyDir) return "EmptyDir";
  if (volume.hostPath) return "HostPath";
  if (volume.downwardAPI) return "Downward API";
  if (volume.nfs) return "NFS";
  if (volume.csi) return "CSI";
  if (volume.image) return "Image";
  return "Volume";
}

function PodOverview({ object, onNavigate, onPortForward, onQuickPortForward, clusterId }: OverviewProps) {
  const containerStatuses = [
    ...(object.status?.initContainerStatuses ?? []),
    ...(object.status?.containerStatuses ?? []),
    ...(object.status?.ephemeralContainerStatuses ?? []),
  ] as Array<Record<string, any>>;
  const initContainers = (object.spec?.initContainers ?? []) as Array<Record<string, any>>;
  const mainContainers = (object.spec?.containers ?? []) as Array<Record<string, any>>;
  const ephemeralContainers = (object.spec?.ephemeralContainers ?? []) as Array<Record<string, any>>;
  const anchor = useId().replace(/[:]/g, "");
  const volumes = (object.spec?.volumes ?? []) as Array<Record<string, any>>;
  const allContainers = [
    ...initContainers.map((container) => ({ container, init: true })),
    ...mainContainers.map((container) => ({ container, init: false })),
  ];
  const volumeIndexByName = new Map(volumes.map((volume, index) => [volume.name, index]));
  // Volume → containers that mount it, used for the cross-reference chips in
  // both the Volumes and Volume mounts sections.
  const mountsByVolume = new Map<
    string,
    Array<{ id: string; container: string; init: boolean; path: string; readOnly?: boolean }>
  >();
  allContainers.forEach(({ container, init }, containerIndex) => {
    ((container.volumeMounts ?? []) as Array<Record<string, any>>).forEach((mount, mountIndex) => {
      const id = `mount-${anchor}-${containerIndex}-${mountIndex}`;
      const list = mountsByVolume.get(mount.name) ?? [];
      list.push({
        id,
        container: container.name,
        init,
        path: mount.mountPath,
        readOnly: mount.readOnly,
      });
      mountsByVolume.set(mount.name, list);
    });
  });
  const claimNames = [
    ...new Set(
      volumes
        .map((volume) => volume.persistentVolumeClaim?.claimName as string | undefined)
        .filter((name): name is string => Boolean(name)),
    ),
  ];
  const claimObjects = useClaimObjects(clusterId, object.metadata?.namespace, claimNames);

  /** The node-reported image for an image volume, when the runtime exposes it. */
  const imageVolumeDigest = (volumeName: string): string | undefined => {
    for (const status of containerStatuses) {
      for (const mount of (status.volumeMounts ?? []) as Array<Record<string, any>>) {
        if (mount.name === volumeName && mount.volumeStatus?.image?.imageRef) {
          return String(mount.volumeStatus.image.imageRef);
        }
      }
    }
    return undefined;
  };

  const renderContainer = (
    container: Record<string, any>,
    order: number,
    init: boolean,
    ephemeral = false,
  ) => {
    const status = containerStatuses.find((entry) => entry.name === container.name);
    return (
      <ContainerCard
        key={container.name}
        container={container}
        order={order}
        init={init}
        ephemeral={ephemeral}
        status={status}
      />
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <DetailSection title={tr("Status")} icon={<Info />}>
        <SplitSummary
          label="Containers"
          segments={[
            {
              label: "Ready",
              value: containerStatuses.filter(
                (entry) => entry.ready && mainContainers.some((container) => container.name === entry.name),
              ).length,
              tone: "success",
            },
            {
              label: "Not ready",
              value: containerStatuses.filter(
                (entry) => !entry.ready && mainContainers.some((container) => container.name === entry.name),
              ).length,
              tone: "error",
            },
          ]}
        />
        <PropertyList>
          <Property label="Phase" value={<ResourceStatusPill object={object} kind="Pod" />} />
          <Property
            label="Node"
            value={<ResourceLink kind="Node" name={object.spec?.nodeName} onNavigate={onNavigate} />}
            copyable
          />
          {/* IPs are addresses, not identifiers: they read in the UI font. */}
          <Property label="Pod IP" value={object.status?.podIP} copyable />
          <Property label="Host IP" value={object.status?.hostIP} copyable />
          <Property label="QoS class" value={object.status?.qosClass} />
          {object.spec?.serviceAccountName ? (
            <Property
              label="Service account"
              value={
                <ResourceLink
                  kind="ServiceAccount"
                  name={object.spec.serviceAccountName}
                  namespace={object.metadata?.namespace}
                  onNavigate={onNavigate}
                />
              }
            />
          ) : null}
          <Property label="Restart policy" value={object.spec?.restartPolicy} />
          <Property label="Priority class" value={object.spec?.priorityClassName} />
          <Property label="Started" value={object.status?.startTime ? formatTimestamp(object.status.startTime) : "–"} />
          <Property
            label="Owner"
            value={
              object.metadata?.ownerReferences?.[0] ? (
                <ResourceLink
                  kind={object.metadata.ownerReferences[0].kind}
                  name={object.metadata.ownerReferences[0].name}
                  namespace={object.metadata.namespace}
                  onNavigate={onNavigate}
                />
              ) : (
                "–"
              )
            }
          />
          <AgeProperty timestamp={object.metadata?.creationTimestamp} />
        </PropertyList>
      </DetailSection>

      <DetailSection title={tr("Pod settings")} icon={<Settings2 />} defaultOpen={false}>
        <PropertyList>
          <Property label="DNS policy" value={object.spec?.dnsPolicy ?? "ClusterFirst (default)"} mono />
          <Property label="Host network" value={object.spec?.hostNetwork ? "Yes" : "No"} />
          <Property
            label="Service links"
            value={
              object.spec?.enableServiceLinks === undefined
                ? "Enabled (default)"
                : object.spec.enableServiceLinks
                  ? "Enabled"
                  : "Disabled"
            }
          />
          <Property
            label="Preemption policy"
            value={object.spec?.preemptionPolicy ?? "PreemptLowerPriority (default)"}
            mono
          />
          <Property
            label="Grace period"
            value={`${object.spec?.terminationGracePeriodSeconds ?? 30}s${
              object.spec?.terminationGracePeriodSeconds === undefined ? " (default)" : ""
            }`}
            mono
          />
        </PropertyList>
      </DetailSection>

      {initContainers.length > 0 ? (
        <DetailSection title={tr("Init containers")} icon={<Box />} count={initContainers.length}>
          <div className="space-y-2">
            {initContainers.map((container, index) => renderContainer(container, index, true))}
          </div>
        </DetailSection>
      ) : null}

      <DetailSection title={tr("Containers")} icon={<Box />} count={mainContainers.length}>
        <div className="space-y-2">
          {mainContainers.map((container, index) => renderContainer(container, index, false))}
        </div>
      </DetailSection>

      {ephemeralContainers.length > 0 ? (
        <DetailSection title={tr("Ephemeral containers")} icon={<Box />} count={ephemeralContainers.length}>
          <div className="space-y-2">
            {ephemeralContainers.map((container, index) =>
              renderContainer(container, index, false, true),
            )}
          </div>
        </DetailSection>
      ) : null}

      {(() => {
        const containers = [
          ...((object.spec?.initContainers ?? []) as Array<Record<string, any>>),
          ...((object.spec?.containers ?? []) as Array<Record<string, any>>),
        ];
        const total = containers.reduce(
          (sum, container) => sum + (container.env?.length ?? 0) + (container.envFrom?.length ?? 0),
          0,
        );
        if (total === 0) return null;
        return (
          <DetailSection title={tr("Environment")} icon={<Settings2 />} defaultOpen={false} count={total}>
            <div className="space-y-2">
              {containers.map((container) => {
                const env = (container.env ?? []) as Array<Record<string, any>>;
                const envFrom = (container.envFrom ?? []) as Array<Record<string, any>>;
                if (env.length === 0 && envFrom.length === 0) return null;
                // Fit the longest key on one line where 60% of the card allows
                // it; only a pathologically long name falls back to wrapping.
                const envKeyLength = Math.max(
                  10,
                  ...env.map((entry) => String(entry.name ?? "").length),
                );
                const envKeyWidth = `max(10ch, min(${envKeyLength + 1}ch, 82%))`;
                return (
                  <div
                    key={container.name}
                    className="overflow-hidden rounded-md border border-theme-border-subtle bg-theme-base"
                  >
                    <div className="border-b border-theme-border-subtle px-2.5 py-1.5 font-mono text-[length:var(--type-body)] font-medium text-theme-text-primary">
                      {container.name}
                    </div>
                    <div className="divide-y divide-theme-border-subtle">
                    {envFrom.map((entry, index) => (
                      <div
                        key={`from-${index}`}
                        className="flex flex-wrap items-center gap-2 px-2.5 py-1 text-[length:var(--type-chrome)] transition-colors hover:bg-overlay-hover"
                      >
                        <span className="shrink-0 text-theme-text-tertiary" style={{ width: envKeyWidth }}>{tr("envFrom")}</span>
                        <EnvReference
                          clusterId={clusterId}
                          namespace={object.metadata?.namespace}
                          kind={entry.configMapRef ? "ConfigMap" : "Secret"}
                          name={entry.configMapRef?.name ?? entry.secretRef?.name}
                          prefix={entry.prefix}
                        />
                      </div>
                    ))}
                    {env.map((entry) => {
                      const ref =
                        entry.valueFrom?.secretKeyRef
                          ? `secret/${entry.valueFrom.secretKeyRef.name}[${entry.valueFrom.secretKeyRef.key}]`
                          : entry.valueFrom?.configMapKeyRef
                            ? `configMap/${entry.valueFrom.configMapKeyRef.name}[${entry.valueFrom.configMapKeyRef.key}]`
                            : entry.valueFrom?.fieldRef
                              ? `fieldRef ${entry.valueFrom.fieldRef.fieldPath}`
                              : entry.valueFrom?.resourceFieldRef
                                ? `resource ${entry.valueFrom.resourceFieldRef.resource}`
                                : undefined;
                      return (
                        <div
                          key={entry.name}
                          className="flex items-start gap-2 px-2.5 py-1 text-[length:var(--type-chrome)] transition-colors hover:bg-overlay-hover"
                        >
                          <span className="shrink-0 break-all font-mono text-[length:var(--type-meta)] text-theme-text-tertiary" style={{ width: envKeyWidth }} title={entry.name}>
                            {entry.name}
                          </span>
                          {entry.valueFrom?.secretKeyRef ? (
                            <EnvReference
                              clusterId={clusterId}
                              namespace={object.metadata?.namespace}
                              kind="Secret"
                              name={entry.valueFrom.secretKeyRef.name}
                              keyName={entry.valueFrom.secretKeyRef.key}
                            />
                          ) : entry.valueFrom?.configMapKeyRef ? (
                            <EnvReference
                              clusterId={clusterId}
                              namespace={object.metadata?.namespace}
                              kind="ConfigMap"
                              name={entry.valueFrom.configMapKeyRef.name}
                              keyName={entry.valueFrom.configMapKeyRef.key}
                            />
                          ) : ref ? (
                            <span className="badge-sm status-unknown max-w-full truncate font-mono">{ref}</span>
                          ) : (
                            <span
                              className="min-w-0 flex-1 truncate font-mono text-theme-text-primary"
                              title={entry.value}
                            >
                              {entry.value === "" ? '""' : entry.value}
                            </span>
                          )}
                        </div>
                      );
                    })}
                    </div>
                  </div>
                );
              })}
            </div>
          </DetailSection>
        );
      })()}

      {(() => {
        const ports = ((object.spec?.containers ?? []) as Array<Record<string, any>>).flatMap((container) =>
          ((container.ports ?? []) as Array<Record<string, any>>).map((port) => ({
            container: container.name,
            name: port.name as string | undefined,
            port: Number(port.containerPort),
            protocol: (port.protocol as string) ?? "TCP",
          })),
        );
        if (ports.length === 0) return null;
        return (
          <DetailSection title={tr("Ports")} icon={<Network />} count={ports.length}>
            <div className="overflow-hidden rounded-md border border-theme-border">
              {ports.map((port, index) => (
                <div
                  key={`${port.container}-${port.port}-${index}`}
                  className="flex items-center gap-2 border-t border-theme-border-subtle px-2 py-1.5 text-[length:var(--type-chrome)] transition-colors first:border-t-0 hover:bg-overlay-hover"
                >
                  <span
                    className="w-24 shrink-0 truncate font-mono text-[length:var(--type-meta)] text-theme-text-tertiary"
                    title={port.container}
                  >
                    {port.container}
                  </span>
                  <button
                    type="button"
                    className="shrink-0 font-mono text-[length:var(--type-body)] text-accent-text hover:underline"
                    title={tr("Start an automatic local port forward")}
                    onClick={() => onQuickPortForward?.(port.port)}
                  >
                    {port.port}
                  </button>
                  <span className="badge-sm badge-protocol shrink-0">{port.protocol}</span>
                  {port.name ? (
                    <span className="min-w-0 flex-1 truncate text-theme-text-secondary">{port.name}</span>
                  ) : (
                    <span className="flex-1" />
                  )}
                  <Button
                    size="xs"
                    variant="ghost"
                    className="shrink-0"
                    onClick={() => onPortForward?.(port.port)}
                  >
                    <Plug className="h-3 w-3" />
                    {tr("Forward")}
                  </Button>
                </div>
              ))}
            </div>
          </DetailSection>
        );
      })()}

      <DetailSection
        title={tr("Conditions")}
        icon={<ShieldCheck />}
        count={object.status?.conditions?.length ?? 0}
      >
        <ConditionsList conditions={object.status?.conditions ?? []} />
      </DetailSection>
      <PodSecuritySection pod={object} />
      <DetailSection title={tr("Volumes")} icon={<Database />} defaultOpen={false}>
        <div className="overflow-hidden rounded-md border border-theme-border">
          {(object.spec?.volumes ?? []).length === 0 ? (
            <div className="px-2 py-1.5 text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No volumes.")}</div>
          ) : (
            volumes.map((volume, volumeIndex) => {
              const namespace = object.metadata?.namespace as string | undefined;
              const configMapName = volume.configMap?.name as string | undefined;
              const secretName = volume.secret?.secretName as string | undefined;
              const claimName = volume.persistentVolumeClaim?.claimName as string | undefined;
              const claim = claimName ? claimObjects.byName.get(claimName) : undefined;
              const claimStatus = claim ? resourceStatus(claim, "PersistentVolumeClaim") : null;
              const claimCapacity = (claim?.status as any)?.capacity?.storage as string | undefined;
              const projectedSources = (volume.projected?.sources ?? []) as Array<Record<string, any>>;
              const mountedBy = mountsByVolume.get(volume.name) ?? [];
              const imageReference = volume.image?.reference as string | undefined;
              // The type badge already names the volume kind; the line to its
              // right carries only data that badge does not (path, driver,
              // server, size limit) so the type never prints twice.
              const detail = volume.hostPath
                ? String(volume.hostPath.path ?? "")
                : volume.nfs
                  ? `${volume.nfs.server ?? ""}:${volume.nfs.path ?? ""}`
                  : volume.csi
                    ? String(volume.csi.driver ?? "")
                    : volume.emptyDir?.sizeLimit
                      ? `sizeLimit ${volume.emptyDir.sizeLimit}`
                      : "";
              const link = (kind: string, name: string, text: string) => (
                <button
                  type="button"
                  className="min-w-0 truncate text-left text-accent-text hover:underline"
                  title={`Open ${kind} ${name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onNavigate(kind, name, namespace);
                  }}
                >
                  {text}
                </button>
              );
              return (
                <div
                  key={volume.name}
                  id={`volume-${anchor}-${volumeIndex}`}
                  className="border-t border-theme-border-subtle px-2 py-1.5 transition-colors first:border-t-0 hover:bg-overlay-hover"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[length:var(--type-body)]">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-theme-border-subtle bg-theme-surface text-theme-text-tertiary">
                      <Database className="h-3 w-3" />
                    </span>
                    <span className="min-w-0 max-w-[14rem] truncate font-mono text-[length:var(--type-chrome)] font-medium text-theme-text-primary">
                      {volume.name}
                    </span>
                    {imageReference ? (
                      <span
                        className="badge-sm status-info max-w-[18rem] shrink-0 truncate font-mono"
                        title={imageVolumeDigest(volume.name) ?? imageReference}
                      >
                        {imageReference}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                      {configMapName ? (
                        link("ConfigMap", configMapName, `configMap/${configMapName}`)
                      ) : secretName ? (
                        link("Secret", secretName, `secret/${secretName}`)
                      ) : volume.persistentVolumeClaim && claimName ? (
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                          {link("PersistentVolumeClaim", claimName, `pvc/${claimName}`)}
                          {claimStatus ? (
                            <span className={cn("badge-sm", toneClass(claimStatus.tone))} title={claimStatus.detail}>
                              {claimStatus.text}
                            </span>
                          ) : claimObjects.error ? (
                            <span className="badge-sm status-unknown" title={claimObjects.error}>
                              {tr("status unavailable")}
                            </span>
                          ) : claimObjects.loading ? (
                            <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">{tr("loading…")}</span>
                          ) : (
                            <span className="badge-sm status-unknown">{tr("not found")}</span>
                          )}
                          {claimCapacity ? (
                            <span className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                              {claimCapacity}
                            </span>
                          ) : null}
                        </span>
                      ) : volume.projected ? (
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-theme-text-secondary">
                          {tr("projected")}
                          {projectedSources.map((source, index) =>
                            source.configMap?.name ? (
                              link("ConfigMap", source.configMap.name, `configMap/${source.configMap.name}${projectedSources.length > 1 ? ` [${index + 1}]` : ""}`)
                            ) : source.secret?.name ? (
                              link("Secret", source.secret.name, `secret/${source.secret.name}${projectedSources.length > 1 ? ` [${index + 1}]` : ""}`)
                            ) : null,
                          )}
                        </span>
                      ) : detail ? (
                        <span className="min-w-0 truncate font-mono text-theme-text-secondary" title={detail}>
                          {detail}
                        </span>
                      ) : null}
                    </span>
                    <span className="badge-sm status-unknown ml-auto shrink-0">{volumeType(volume)}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-8 text-[length:var(--type-meta)]">
                    {mountedBy.length ? (
                      <>
                        <span className="uppercase tracking-[0.04em] text-theme-text-disabled">{tr("Mounted by")}</span>
                        {mountedBy.map((mount) => (
                          <span
                            key={mount.id}
                            className="max-w-full truncate rounded border border-theme-border-subtle bg-theme-surface px-1.5 py-0.5 font-mono text-theme-text-secondary"
                          >
                            {mount.container}
                            {mount.init ? " · init" : ""}{" "}
                            <span className="text-theme-text-tertiary">→ {mount.path}</span>
                            {mount.readOnly ? <span className="ml-1 text-theme-text-disabled">{tr("ro")}</span> : null}
                          </span>
                        ))}
                      </>
                    ) : (
                      <span className="text-theme-text-disabled">{tr("Not mounted by any container.")}</span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </DetailSection>

      {(() => {
        const containers = [
          ...((object.spec?.initContainers ?? []) as Array<Record<string, any>>).map((container) => ({
            container,
            init: true,
          })),
          ...((object.spec?.containers ?? []) as Array<Record<string, any>>).map((container) => ({
            container,
            init: false,
          })),
        ];
        const mountCount = containers.reduce(
          (sum, entry) => sum + (entry.container.volumeMounts?.length ?? 0),
          0,
        );
        return (
          <DetailSection
            title={tr("Volume mounts")}
            icon={<FolderTree />}
            defaultOpen={false}
            count={mountCount}
          >
            {mountCount === 0 ? (
              <div className="px-2 py-1.5 text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No volume mounts.")}</div>
            ) : (
              <div className="overflow-hidden rounded-md border border-theme-border">
                {containers
                  .filter((entry) => (entry.container.volumeMounts ?? []).length > 0)
                  .map(({ container, init }, groupIndex) => (
                    <div
                      key={`${init ? "init" : "app"}-${container.name}`}
                      className={cn(
                        "px-2 py-1.5 transition-colors hover:bg-overlay-hover",
                        groupIndex > 0 && "border-t border-theme-border-subtle",
                      )}
                    >
                      <div className="mb-1 flex items-center gap-2 text-[length:var(--type-meta)] font-medium text-theme-text-primary">
                        <span className="truncate font-mono text-[length:var(--type-body)]">{container.name}</span>
                        {init ? <span className="badge-sm status-unknown">{tr("init")}</span> : null}
                      </div>
                      <div className="space-y-0.5">
                        {(container.volumeMounts as Array<Record<string, any>>).map((mount) => {
                          const volumeIndex = volumeIndexByName.get(mount.name);
                          const volume = volumeIndex !== undefined ? volumes[volumeIndex] : undefined;
                          // A mount links to the resource that backs its volume
                          // (ConfigMap/Secret/PVC), never to the volume row: the
                          // previous scroll jumped the drawer around without
                          // telling the user anything.
                          const target = volume?.configMap?.name
                            ? { kind: "ConfigMap", name: String(volume.configMap.name) }
                            : volume?.secret?.secretName
                              ? { kind: "Secret", name: String(volume.secret.secretName) }
                              : volume?.persistentVolumeClaim?.claimName
                                ? {
                                    kind: "PersistentVolumeClaim",
                                    name: String(volume.persistentVolumeClaim.claimName),
                                  }
                                : null;
                          return (
                            <div
                              key={`${container.name}-${mount.mountPath}`}
                              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded px-1.5 py-1 font-mono text-[length:var(--type-meta)] transition-colors hover:bg-theme-base"
                            >
                              <span
                                className="min-w-0 flex-1 truncate text-theme-text-primary"
                                title={mount.mountPath}
                              >
                                {mount.mountPath}
                              </span>
                              {target ? (
                                <button
                                  type="button"
                                  title={`Open ${target.kind} ${target.name}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    onNavigate(target.kind, target.name, object.metadata?.namespace);
                                  }}
                                  className="shrink-0 rounded border border-theme-border-subtle bg-theme-surface px-1.5 py-0.5 text-accent-text transition-colors hover:border-theme-border hover:underline"
                                >
                                  ← {mount.name}
                                </button>
                              ) : (
                                <span
                                  className="shrink-0 rounded border border-theme-border-subtle bg-theme-surface px-1.5 py-0.5 text-theme-text-secondary"
                                  title={
                                    volumeIndex === undefined
                                      ? `Volume ${mount.name} is not declared`
                                      : `Volume ${mount.name} has no backing resource`
                                  }
                                >
                                  ← {mount.name}
                                </span>
                              )}
                              {mount.subPath ? (
                                <span className="shrink-0 text-theme-text-disabled">
                                  {tr("subPath:")} {mount.subPath}
                                </span>
                              ) : null}
                              {mount.readOnly ? (
                                <span className="badge-sm status-unknown shrink-0">{tr("ro")}</span>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </DetailSection>
        );
      })()}

      <DetailSection title={tr("Scheduling")} icon={<Settings2 />} defaultOpen={false}>
        <PropertyList>
          <Property
            label="Node selector"
            value={
              Object.keys(object.spec?.nodeSelector ?? {}).length ? (
                <span className="flex flex-wrap gap-1">
                  {Object.entries(object.spec.nodeSelector as Record<string, string>).map(([key, value]) => (
                    <span key={key} className="badge-sm status-unknown font-mono">
                      {key}={value}
                    </span>
                  ))}
                </span>
              ) : (
                "–"
              )
            }
          />
          <Property label="Priority class" value={object.spec?.priorityClassName ?? "–"} />
        </PropertyList>
      </DetailSection>

      <DetailSection title={tr("Tolerations")} icon={<ShieldCheck />} defaultOpen={false} count={object.spec?.tolerations?.length ?? 0}>
        {(object.spec?.tolerations ?? []).length === 0 ? (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No tolerations.")}</div>
        ) : (
          <>
            <div className="overflow-hidden rounded-md border border-theme-border">
              {(object.spec.tolerations as Array<Record<string, any>>).map((toleration, index) => {
                const effect = String(toleration.effect ?? "All");
                return (
                  <div
                    key={`${toleration.key ?? "*"}-${index}`}
                    className={cn(
                      "flex items-center gap-2 px-2 py-1.5",
                      index > 0 && "border-t border-theme-border-subtle",
                    )}
                  >
                    <span
                      className={cn(
                        "badge-sm shrink-0",
                        effect === "NoExecute"
                          ? "status-unhealthy"
                          : effect === "NoSchedule"
                            ? "status-degraded"
                            : "status-neutral",
                      )}
                    >
                      {effect}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--type-chrome)] text-theme-text-primary">
                      {toleration.key ? toleration.key : "*"}
                      {toleration.value !== undefined && toleration.value !== null ? (
                        <span className="text-theme-text-secondary">={String(toleration.value)}</span>
                      ) : null}
                    </span>
                    <span className="shrink-0 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                      {toleration.operator ?? "Equal"}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 text-[length:var(--type-meta)] text-theme-text-tertiary">
              {tr("Tolerations let this pod run on nodes that carry these taints; a taint with no matching toleration keeps it away.")}
            </div>
          </>
        )}
      </DetailSection>

      <DetailSection title={tr("Affinity")} icon={<Settings2 />} defaultOpen={false} count={object.spec?.affinity ? 1 : 0}>
        <AffinityView affinity={object.spec?.affinity} />
      </DetailSection>

      <PermissionsSection
        clusterId={clusterId}
        namespace={object.metadata?.namespace}
        saName={object.spec?.serviceAccountName ?? "default"}
        variant="pod"
        onNavigate={onNavigate}
      />

      <PolicySection
        clusterId={clusterId}
        kind={object.kind}
        namespace={object.metadata?.namespace}
        name={object.metadata?.name ?? ""}
      />
    </div>
  );
}

function WorkloadOverview({ object, onNavigate, clusterId }: OverviewProps) {
  const spec = object.spec ?? {};
  const status = object.status ?? {};
  const containers = (spec.template?.spec?.containers ?? []) as Array<Record<string, any>>;
  // Deployment/StatefulSet/ReplicaSet report readyReplicas against spec.replicas;
  // DaemonSets report desiredNumberScheduled/numberReady. Same split either way.
  const desiredReplicas = Number(
    status.desiredNumberScheduled ?? spec.replicas ?? status.replicas ?? 0,
  );
  const readyReplicas = Number(status.readyReplicas ?? status.numberReady ?? 0);
  const unavailableReplicas = Math.max(desiredReplicas - readyReplicas, 0);

  return (
    <div className="flex flex-col gap-4">
      <DetailSection title={tr("Status")} icon={<Info />}>
        <SplitSummary
          label="Replicas"
          segments={[
            { label: "Ready", value: readyReplicas, tone: "success" },
            { label: "Unavailable", value: unavailableReplicas, tone: "error" },
          ]}
        />
        <PropertyList>
          <Property label="Status" value={<ResourceStatusPill object={object} kind={object.kind} />} />
          <Property label="Desired replicas" value={spec.replicas ?? 1} />
          <Property label="Ready replicas" value={status.readyReplicas ?? 0} />
          <Property label="Available replicas" value={status.availableReplicas ?? 0} />
          <Property label="Updated replicas" value={status.updatedReplicas ?? 0} />
          {status.unavailableReplicas ? (
            <Property
              label="Unavailable"
              value={<span className="text-status-error">{status.unavailableReplicas}</span>}
            />
          ) : null}
          <Property label="Observed generation" value={`${status.observedGeneration ?? 0} / ${object.metadata?.generation ?? 0}`} />
          <Property label="Strategy" value={spec.strategy?.type ?? spec.updateStrategy?.type ?? "–"} />
          <Property label="Revision history" value={spec.revisionHistoryLimit ?? "–"} />
          {/* Owner stays in Status: Pod → ReplicaSet → Deployment must be one
              click each, not hidden inside a collapsed section. */}
          <Property
            label="Owner"
            value={
              object.metadata?.ownerReferences?.[0]?.name ? (
                <ResourceLink
                  kind={object.metadata.ownerReferences[0].kind}
                  name={object.metadata.ownerReferences[0].name}
                  namespace={object.metadata.namespace}
                  onNavigate={onNavigate}
                />
              ) : (
                "–"
              )
            }
          />
          <AgeProperty timestamp={object.metadata?.creationTimestamp} />
        </PropertyList>
      </DetailSection>

      <DetailSection title={tr("Selector")} icon={<Network />}>
        <div className="flex flex-wrap gap-1">
          {Object.entries(spec.selector?.matchLabels ?? {}).map(([key, value]) => (
            <span key={key} className="badge-sm status-unknown font-mono">
              {key}={String(value)}
            </span>
          ))}
          {Object.keys(spec.selector?.matchLabels ?? {}).length === 0 ? (
            <span className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No matchLabels selector.")}</span>
          ) : null}
        </div>
      </DetailSection>

      <DetailSection title={tr("Containers")} icon={<Box />} count={containers.length}>
        <div className="space-y-2">
          {containers.map((container, index) => (
            <ContainerCard key={container.name} container={container} order={index} />
          ))}
        </div>
      </DetailSection>

      <DetailSection title={tr("Conditions")} icon={<ShieldCheck />} count={status.conditions?.length ?? 0}>
        <ConditionsList conditions={status.conditions ?? []} />
      </DetailSection>

      <PermissionsSection
        clusterId={clusterId}
        namespace={object.metadata?.namespace}
        saName={object.spec?.template?.spec?.serviceAccountName ?? "default"}
        variant="workload"
        onNavigate={onNavigate}
      />

      <PolicySection
        clusterId={clusterId}
        kind={object.kind}
        namespace={object.metadata?.namespace}
        name={object.metadata?.name ?? ""}
      />
    </div>
  );
}

function JobOverview({ object, onToggleSuspend }: OverviewProps) {
  const isCron = object.kind === "CronJob";
  const status = object.status ?? {};
  const spec = object.spec ?? {};
  const suspended = isSuspended(object);
  const templateSpec = isCron
    ? (spec.jobTemplate?.spec?.template?.spec as Record<string, any> | undefined)
    : (spec.template?.spec as Record<string, any> | undefined);
  const containers = (templateSpec?.containers ?? []) as Array<Record<string, any>>;
  const initContainers = (templateSpec?.initContainers ?? []) as Array<Record<string, any>>;

  return (
    <div className="flex flex-col gap-4">
      <DetailSection title={tr("Status")} icon={<Info />}>
        {!isCron ? (
          <SplitSummary
            label="Pods"
            segments={[
              { label: "Succeeded", value: Number(status.succeeded ?? 0), tone: "success" },
              { label: "Active", value: Number(status.active ?? 0), tone: "info" },
              { label: "Failed", value: Number(status.failed ?? 0), tone: "error" },
            ]}
          />
        ) : null}
        <PropertyList>
          <Property label="Status" value={<ResourceStatusPill object={object} kind={object.kind} />} />
          {isCron ? (
            <>
              <Property label="Schedule" value={<span className="font-mono">{spec.schedule}</span>} />
              <Property label="Suspended" value={spec.suspend ? "Yes" : "No"} />
              <Property label="Concurrency policy" value={spec.concurrencyPolicy ?? "Allow"} />
              <Property label="Last schedule" value={status.lastScheduleTime ? formatTimestamp(status.lastScheduleTime) : "–"} />
              <Property label="Active jobs" value={status.active?.length ?? 0} />
            </>
          ) : (
            <>
              <Property label="Succeeded" value={status.succeeded ?? 0} />
              <Property label="Failed" value={status.failed ?? 0} />
              <Property label="Active" value={status.active ?? 0} />
              <Property label="Completions" value={`${status.succeeded ?? 0} / ${spec.completions ?? 1}`} />
              <Property label="Parallelism" value={spec.parallelism ?? 1} />
              <Property label="Suspended" value={suspended ? "Yes" : "No"} />
              <Property label="Started" value={status.startTime ? formatTimestamp(status.startTime) : "–"} />
              <Property label="Completed" value={status.completionTime ? formatTimestamp(status.completionTime) : "–"} />
            </>
          )}
          <AgeProperty timestamp={object.metadata?.creationTimestamp} />
        </PropertyList>
        {onToggleSuspend ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-theme-border-subtle pt-2.5">
            <button
              type="button"
              className="flex h-7 items-center gap-1.5 rounded-lg border border-theme-border-light bg-theme-elevated px-2.5 text-[length:var(--type-meta)] font-medium text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
              onClick={onToggleSuspend}
            >
              {suspended ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
              {suspended ? "Resume" : "Suspend"}
            </button>
          </div>
        ) : null}
      </DetailSection>

      <DetailSection title={tr("Conditions")} icon={<ShieldCheck />}>
        <ConditionsList conditions={status.conditions ?? []} />
      </DetailSection>

      {initContainers.length > 0 ? (
        <DetailSection title={tr("Init containers")} icon={<Box />} count={initContainers.length}>
          <div className="space-y-2">
            {initContainers.map((container, index) => (
              <ContainerCard key={container.name} container={container} order={index} init />
            ))}
          </div>
        </DetailSection>
      ) : null}

      {containers.length > 0 ? (
        <DetailSection title={tr("Containers")} icon={<Box />} count={containers.length}>
          <div className="space-y-2">
            {containers.map((container, index) => (
              <ContainerCard key={container.name} container={container} order={index} />
            ))}
          </div>
        </DetailSection>
      ) : null}

      {!isCron ? (
        <DetailSection title={tr("Pod template")} icon={<Box />} defaultOpen={false}>
          <NestedObject value={spec.template} />
        </DetailSection>
      ) : null}
    </div>
  );
}

function ServiceAccountOverview({ object, clusterId, onNavigate }: OverviewProps) {
  return (
    <div className="flex flex-col gap-4">
      <ServiceAccountRbacSections
        clusterId={clusterId}
        namespace={object.metadata?.namespace}
        name={object.metadata?.name ?? ""}
        onNavigate={onNavigate}
      />
      <ServiceAccountExtras object={object} />
    </div>
  );
}

function RoleOverview({ object, clusterId, onNavigate }: OverviewProps) {
  return (
    <div className="flex flex-col gap-4">
      <RoleBindingsSection clusterId={clusterId} object={object} onNavigate={onNavigate} />
      <RoleRbacSections object={object} />
    </div>
  );
}

function RoleBindingOverview({ object, clusterId, onNavigate }: OverviewProps) {
  return (
    <div className="flex flex-col gap-4">
      <RoleBindingRbacSections clusterId={clusterId} object={object} onNavigate={onNavigate} />
    </div>
  );
}

function IngressOverview({ object }: OverviewProps) {
  const spec = object.spec ?? {};
  return (
    <div className="flex flex-col gap-4">
      <DetailSection title={tr("Ingress")} icon={<Network />}>
        <PropertyList>
          <Property label="Class" value={spec.ingressClassName} />
          <Property label="Address" value={object.status?.loadBalancer?.ingress?.map((entry: any) => entry.ip ?? entry.hostname).join(", ")} />
          <Property label="Default backend" value={spec.defaultBackend?.service?.name} />
          <AgeProperty timestamp={object.metadata?.creationTimestamp} />
        </PropertyList>
      </DetailSection>

      <DetailSection title={tr("Rules")} icon={<Network />} count={spec.rules?.length ?? 0}>
        <div className="space-y-2">
          {(spec.rules ?? []).map((rule: any, index: number) => (
            <div key={index} className="card-inner">
              <div className="text-[length:var(--type-body)] font-medium text-theme-text-primary">{rule.host ?? "*"}</div>
              <div className="mt-1 space-y-0.5">
                {(rule.http?.paths ?? []).map((path: any, pathIndex: number) => (
                  <div key={pathIndex} className="flex items-center gap-2 font-mono text-[length:var(--type-chrome)]">
                    <span className="text-theme-text-secondary">{path.path ?? "/"}</span>
                    <span className="text-theme-text-disabled">→</span>
                    <span className="text-theme-text-secondary">
                      {path.backend?.service?.name}:{path.backend?.service?.port?.number ?? path.backend?.service?.port?.name}
                    </span>
                    <span className="text-theme-text-disabled">{path.pathType ?? "Prefix"}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {(spec.rules ?? []).length === 0 ? <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No rules.")}</div> : null}
        </div>
      </DetailSection>

      <DetailSection title={tr("TLS")} icon={<ShieldCheck />} count={spec.tls?.length ?? 0} defaultOpen={false}>
        {(spec.tls ?? []).map((tls: any, index: number) => (
          <div key={index} className="flex items-center gap-2 text-[length:var(--type-body)]">
            <span className="font-mono text-theme-text-secondary">{(tls.hosts ?? []).join(", ") || "*"}</span>
            <span className="text-theme-text-disabled">→</span>
            <span className="font-mono text-theme-text-tertiary">{tls.secretName}</span>
          </div>
        ))}
        {(spec.tls ?? []).length === 0 ? <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No TLS configuration.")}</div> : null}
      </DetailSection>
    </div>
  );
}

/** Radar's Certificate Info for TLS Secrets: subject, issuer and expiry. */
function CertificateSection({ object }: { object: AnyObject }) {
  const crt = (object.data as Record<string, string> | undefined)?.["tls.crt"];
  if (!crt) return null;
  const info = parseCertificate(crt);
  if (!info?.notAfter) {
    return (
      <DetailSection title={tr("Certificate")} icon={<ShieldCheck />}>
        <div className="text-[length:var(--type-body)] text-status-warning">
          {tr("The value in")} <span className="font-mono">{tr("tls.crt")}</span> {tr("is not a readable X.509 certificate.")}
        </div>
      </DetailSection>
    );
  }
  const days = daysUntil(info.notAfter) ?? 0;
  // Severity ramp (lib/status.ts): expired/≤7d critical (red), ≤30d high
  // (orange), <90d medium (amber) — the table's Expires column shows the same
  // graduation.
  const severity = certExpirySeverity(days);
  const critical = severity === "critical";
  const high = severity === "high";
  const medium = severity === "medium";
  return (
    <>
      {critical || high || medium ? (
        <div
          className={cn(
            "rounded-lg border px-3 py-2 text-[length:var(--type-body)]",
            critical
              ? "border-status-error-border bg-status-error-bg text-status-error"
              : high
                ? "border-status-orange-border bg-status-orange-bg text-status-orange"
                : "border-status-warning-border bg-status-warning-bg text-status-warning",
          )}
        >
          <div className="font-medium">
            {days < 0
              ? `Certificate expired ${Math.abs(days)}d ago`
              : `Certificate expires in ${days}d`
            }
          </div>
          <div className="mt-1 text-[length:var(--type-chrome)]">
            {days < 0
              ? "Replace the certificate or check the renewal controller."
              : "Check that cert-manager or your CA is renewing this certificate."}
          </div>
        </div>
      ) : null}
      <DetailSection title={tr("Certificate")} icon={<ShieldCheck />}>
        <PropertyList>
          <Property label="Subject (CN)" value={info.subjectCn} mono />
          <Property
            label="SANs"
            value={
              info.sans?.length ? (
                <span className="flex flex-wrap gap-1">
                  {info.sans.map((san) => (
                    <span key={san} className="badge-sm status-neutral font-mono">
                      {san}
                    </span>
                  ))}
                </span>
              ) : undefined
            }
          />
          <Property label="Issuer" value={info.issuerCn} mono />
          <Property label="Key type" value={info.keyType} mono />
          <Property label="Serial" value={info.serialNumber} mono />
          <Property
            label="Not before"
            value={info.notBefore ? formatTimestamp(info.notBefore.toISOString()) : "–"}
            mono
          />
          <Property
            label="Expires"
            value={
              <span
                className={cn(
                  critical
                    ? "text-status-error"
                    : high
                      ? "text-status-orange"
                      : medium
                        ? "text-status-warning"
                        : "text-status-success",
                )}
              >
                {formatTimestamp(info.notAfter.toISOString())} ({days}d)
              </span>
            }
            mono
          />
        </PropertyList>
      </DetailSection>
    </>
  );
}

function DataOverview({ object, onEditData }: OverviewProps) {
  const isSecret = object.kind === "Secret";
  const data = isSecret ? (object.data ?? {}) : { ...(object.data ?? {}), ...(object.binaryData ?? {}) };
  const rawBytes = Object.values(data as Record<string, string>).reduce<number>((sum, value) => sum + String(value ?? "").length, 0);
  const size = formatBytes(isSecret ? Math.floor((rawBytes * 3) / 4) : rawBytes);
  const typeMeta = isSecret ? (
    <>
      <span className="text-theme-text-secondary">{tr("type:")} {String(object.type ?? "Opaque")}</span>
      <span>{tr("· keys:")} {Object.keys(object.data ?? {}).length}</span>
      <span>{tr("· size:")} {size}</span>
    </>
  ) : (
    <>
      <span className="text-theme-text-secondary">{tr("kind: ConfigMap")}</span>
      <span>{tr("· keys:")} {Object.keys(object.data ?? {}).length}</span>
      <span>{tr("· binary:")} {Object.keys(object.binaryData ?? {}).length}</span>
      <span>{tr("· size:")} {size}</span>
    </>
  );
  return (
    <div className="flex flex-col gap-4">
      {isSecret ? <CertificateSection object={object} /> : null}
      {object.immutable ? (
        <div className="rounded-lg border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[length:var(--type-body)] text-status-warning">
          <div className="font-medium">{tr("Immutable")} {isSecret ? "Secret" : "ConfigMap"}</div>
          <div className="mt-1 text-[length:var(--type-chrome)]">
            {tr("Kubernetes rejects changes to its keys — edit requires deleting and recreating the object.")}
          </div>
        </div>
      ) : null}
      <DetailSection title={isSecret ? tr("Secret") : tr("ConfigMap")} icon={<FileSliders />}>
        <PropertyList>
          {isSecret ? <Property label="Type" value={object.type} /> : null}
          <Property label="Keys" value={Object.keys(data).length} />
          <Property label="Immutable" value={object.immutable ? "Yes" : "No"} />
          <AgeProperty timestamp={object.metadata?.creationTimestamp} />
        </PropertyList>
      </DetailSection>
      <DetailSection
        title={tr("Data")}
        icon={<Database />}
        count={Object.keys(data).length}
        actions={
          <Button size="xs" variant="secondary" onClick={() => onEditData?.()}>
            Edit
          </Button>
        }
      >
        <div className="mb-2 flex items-center gap-2 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
          <span className="truncate text-theme-text-secondary">{object.metadata?.name}</span>
          <span>·</span>
          <span>{Object.keys(data).length} {tr("keys")}</span>
          {object.metadata?.namespace ? <span>· {object.metadata.namespace}</span> : null}
        </div>
        <KeyValueList
          key={String(object.metadata?.uid ?? object.metadata?.name ?? "data")}
          data={data as Record<string, string>}
          secret={isSecret}
          meta={typeMeta}
        />
      </DetailSection>
    </div>
  );
}

function NamespaceOverview({ object }: OverviewProps) {
  const labels = object.metadata?.labels ?? {};
  return (
    <div className="flex flex-col gap-4">
      <DetailSection title={tr("Namespace")} icon={<Info />}>
        <PropertyList>
          <Property label="Status" value={<ResourceStatusPill object={object} kind="Namespace" />} />
          <AgeProperty timestamp={object.metadata?.creationTimestamp} />
          <Property label="Labels" value={Object.keys(labels).length} />
        </PropertyList>
      </DetailSection>
      <DetailSection title={tr("Labels")} icon={<Settings2 />} defaultOpen={false}>
        {Object.keys(labels).length === 0 ? (
          <span className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No labels.")}</span>
        ) : (
          <div className="divide-y divide-theme-border-subtle">
            {Object.entries(labels)
              .sort(([left], [right]) => left.localeCompare(right))
              .map(([key, value]) => (
                <div
                  key={key}
                  className="flex items-baseline gap-1 py-1 font-mono text-[length:var(--type-chrome)] leading-5 first:pt-0 last:pb-0"
                >
                  <span className="min-w-0 break-all text-theme-text-tertiary">{key}</span>
                  <span className="shrink-0 text-theme-text-disabled">=</span>
                  <span className="min-w-0 break-all text-theme-text-primary">
                    {String(value) === "" ? '""' : String(value)}
                  </span>
                </div>
              ))}
          </div>
        )}
      </DetailSection>
    </div>
  );
}

function EventOverview({ object, onNavigate }: OverviewProps) {
  const facts = eventFacts(object);
  return (
    <div className="flex flex-col gap-4">
      <DetailSection title={tr("Event")} icon={<Info />}>
        <PropertyList>
          <Property label="Type" value={<ResourceStatusPill object={object} kind="Event" />} />
          <Property label="Reason" value={facts.reason} />
          <Property label="Message" value={facts.message} />
          <Property label="Count" value={facts.count} />
          <Property
            label="First seen"
            value={facts.firstTimestamp ? formatTimestamp(facts.firstTimestamp) : "–"}
          />
          <Property label="Last seen" value={facts.timestamp ? formatTimestamp(facts.timestamp) : "–"} />
          <Property label="Source" value={facts.source?.component} />
          <Property
            label="Involved object"
            value={
              <ResourceLink
                kind={facts.regarding.kind ?? ""}
                name={facts.regarding.name}
                namespace={facts.regarding.namespace}
                onNavigate={onNavigate}
              />
            }
          />
        </PropertyList>
      </DetailSection>
    </div>
  );
}

function CrdOverview({ object }: OverviewProps) {
  const spec = (object.spec ?? {}) as Record<string, any>;
  const status = (object.status ?? {}) as Record<string, any>;
  const names = (spec.names ?? {}) as Record<string, any>;
  const versions = (spec.versions ?? []) as Array<Record<string, any>>;
  const stored = versions.find((version) => version.storage);
  const primary = stored ?? versions[0];
  const conditions = (status.conditions ?? []) as Array<Record<string, any>>;

  return (
    <div className="flex flex-col gap-4">
      <DetailSection title={tr("Summary")} icon={<Info />}>
        <div className="grid grid-cols-2 gap-2">
          {[
            { label: "Group", value: spec.group ?? "–" },
            { label: "Kind", value: names.kind ?? "–" },
            { label: "Scope", value: spec.scope ?? "–" },
            { label: "Versions", value: String(versions.length) },
          ].map((card) => (
            <div key={card.label} className="card-inner group min-w-0">
              <div className="text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-tertiary">{card.label}</div>
              <div className="mt-0.5 flex items-center gap-1">
                <div className="min-w-0 truncate font-mono text-[length:var(--type-body)] font-semibold text-theme-text-primary" title={card.value}>
                  {card.value}
                </div>
                {card.value !== "–" ? (
                  <CopyIconButton text={card.value} label={`Copy ${card.label.toLowerCase()}`} />
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </DetailSection>

      <DetailSection title={tr("Definition")} icon={<Settings2 />}>
        <PropertyList>
          <Property label="Group / version" value={`${spec.group ?? "–"}/${primary?.name ?? "–"}`} mono copyable />
          <Property label="Scope" value={spec.scope === "Namespaced" ? "Namespaced" : "Cluster-scoped"} />
          <Property label="Plural" value={names.plural} mono />
          <Property label="Singular" value={names.singular} mono />
          <Property label="Short names" value={(names.shortNames ?? []).join(", ") || "–"} />
          <Property label="Categories" value={(names.categories ?? []).join(", ") || "–"} />
          <Property label="Conversion" value={spec.conversion?.strategy ?? "None"} />
          <Property label="Preserve unknown fields" value={spec.preserveUnknownFields ? "Yes" : "No"} />
          <AgeProperty timestamp={object.metadata?.creationTimestamp} />
        </PropertyList>
      </DetailSection>

      <DetailSection title={tr("Versions")} icon={<Database />} count={versions.length}>
        <div className="space-y-1.5">
          {versions.map((version) => (
            <div key={version.name} className="rounded-md border border-theme-border-subtle bg-theme-base p-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[length:var(--type-body)] font-medium text-theme-text-primary">{version.name}</span>
                {version.storage ? <span className="badge-sm status-neutral">{tr("storage")}</span> : null}
                {version.served ? (
                  <span className="badge-sm status-healthy">{tr("served")}</span>
                ) : (
                  <span className="badge-sm status-unknown">{tr("not served")}</span>
                )}
                <span className="ml-auto text-[length:var(--type-meta)] text-theme-text-tertiary">
                  {version.schema ? "OpenAPI schema" : "no schema"} ·{" "}
                  {version.additionalPrinterColumns?.length ?? 0} {tr("printer columns")}
                </span>
              </div>
              {version.additionalPrinterColumns?.length ? (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {version.additionalPrinterColumns.map((column: any) => (
                    <span key={column.name} className="badge-sm status-unknown font-mono" title={column.jsonPath}>
                      {column.name}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </DetailSection>

      <DetailSection title={tr("Conditions")} icon={<ShieldCheck />} count={conditions.length} defaultOpen={false}>
        {conditions.length ? (
          <ConditionsList conditions={conditions} />
        ) : (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No conditions reported by the API.")}</div>
        )}
      </DetailSection>

      <DetailSection
        title={tr("Printer columns")}
        icon={<FileSliders />}
        count={versions.reduce((sum, version) => sum + (version.additionalPrinterColumns?.length ?? 0), 0)}
        defaultOpen={false}
      >
        <div className="space-y-2">
          {versions.map((version) =>
            version.additionalPrinterColumns?.length ? (
              <div key={version.name}>
                <div className="mb-1 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">{version.name}</div>
                <div className="overflow-hidden rounded-md border border-theme-border">
                  <div className="grid grid-cols-[1.2fr_0.7fr_1.8fr_60px] border-b border-theme-border bg-theme-base px-2 py-1 text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-tertiary">
                    <span>{tr("Name")}</span>
                    <span>{tr("Type")}</span>
                    <span>{tr("JSON path")}</span>
                    <span className="text-right">{tr("Priority")}</span>
                  </div>
                  {version.additionalPrinterColumns.map((column: any) => (
                    <div
                      key={column.name}
                      className="grid grid-cols-[1.2fr_0.7fr_1.8fr_60px] items-center border-b-subtle px-2 py-1 text-[length:var(--type-meta)] last:border-0"
                    >
                      <span className="truncate text-theme-text-primary">{column.name}</span>
                      <span className="text-theme-text-tertiary">{column.type}</span>
                      <span className="truncate font-mono text-theme-text-secondary" title={column.jsonPath}>
                        {column.jsonPath}
                      </span>
                      <span className="text-right font-mono text-theme-text-tertiary">{column.priority ?? 0}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null,
          )}
        </div>
      </DetailSection>
    </div>
  );
}

function HpaOverview({ object }: OverviewProps) {
  const spec = object.spec ?? {};
  const status = object.status ?? {};
  return (
    <div className="flex flex-col gap-4">
      <DetailSection title={tr("Autoscaling")} icon={<Settings2 />}>
        <PropertyList>
          <Property label="Status" value={<ResourceStatusPill object={object} kind="HorizontalPodAutoscaler" />} />
          <Property label="Target" value={`${spec.scaleTargetRef?.kind}/${spec.scaleTargetRef?.name}`} />
          <Property label="Min replicas" value={spec.minReplicas ?? 1} />
          <Property label="Max replicas" value={spec.maxReplicas} />
          <Property label="Current replicas" value={status.currentReplicas ?? 0} />
          <Property label="Desired replicas" value={status.desiredReplicas ?? 0} />
          <Property label="Last scale" value={status.lastScaleTime ? formatTimestamp(status.lastScaleTime) : "–"} />
        </PropertyList>
      </DetailSection>
      <DetailSection title={tr("Metrics")} icon={<Cpu />} count={spec.metrics?.length ?? 0}>
        <div className="space-y-1">
          {(spec.metrics ?? []).map((metric: any, index: number) => (
            <div key={index} className="flex items-center gap-2 text-[length:var(--type-body)]">
              <span className="badge-sm status-unknown">{metric.type}</span>
              <span className="text-theme-text-secondary">
                {metric.resource?.name ?? metric.pods?.metric?.name ?? metric.object?.metric?.name ?? "–"}
              </span>
              <span className="ml-auto font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                {metric.resource?.target?.averageUtilization
                  ? `${metric.resource.target.averageUtilization}%`
                  : metric.resource?.target?.averageValue ?? "–"}
              </span>
            </div>
          ))}
        </div>
      </DetailSection>
      <DetailSection title={tr("Conditions")} icon={<ShieldCheck />}>
        <ConditionsList conditions={status.conditions ?? []} />
      </DetailSection>
    </div>
  );
}

function MatchExpressions({ selector }: { selector: any }) {
  const labels = Object.entries(selector?.matchLabels ?? {}) as Array<[string, string]>;
  const expressions = (selector?.matchExpressions ?? []) as Array<Record<string, any>>;
  const fields = (selector?.matchFields ?? []) as Array<Record<string, any>>;
  if (labels.length === 0 && expressions.length === 0 && fields.length === 0) {
    return <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">{tr("any")}</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {labels.map(([key, value]) => (
        <span key={key} className="badge-sm status-unknown max-w-full truncate font-mono">
          {key}={value}
        </span>
      ))}
      {expressions.map((expression, index) => (
        <span key={`${expression.key}-${index}`} className="badge-sm status-unknown max-w-full truncate font-mono">
          {expression.key} {expression.operator}
          {expression.values?.length ? ` (${expression.values.join(", ")})` : ""}
        </span>
      ))}
      {fields.map((field, index) => (
        <span key={`field-${field.key}-${index}`} className="badge-sm status-unknown max-w-full truncate font-mono">
          {tr("field:")}{field.key} {field.operator}
          {field.values?.length ? ` (${field.values.join(", ")})` : ""}
        </span>
      ))}
    </div>
  );
}

function AffinityView({ affinity }: { affinity: any }) {
  if (!affinity) return <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No affinity rules.")}</div>;

  const node = affinity.nodeAffinity;
  const pod = affinity.podAffinity;
  const anti = affinity.podAntiAffinity;
  const requiredTerms = node?.requiredDuringSchedulingIgnoredDuringExecution?.nodeSelectorTerms ?? [];
  const preferredTerms = node?.preferredDuringSchedulingIgnoredDuringExecution ?? [];

  const renderPodTerms = (terms: any[], label: string) => {
    if (!terms?.length) return null;
    return (
      <div>
        <div className="mb-1 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">{label}</div>
        <div className="space-y-1">
          {terms.map((term, index) => {
            const affinityTerm = term.podAffinityTerm ?? term;
            return (
              <div key={index} className="card-inner text-[length:var(--type-chrome)]">
                <div className="flex flex-wrap items-center gap-2 text-theme-text-secondary">
                  {term.weight !== undefined ? <span className="badge-sm status-neutral">{tr("weight")} {term.weight}</span> : null}
                  <span>
                    {tr("topology:")} <span className="font-mono text-theme-text-primary">{affinityTerm.topologyKey ?? "–"}</span>
                  </span>
                  {affinityTerm.namespaces?.length ? (
                    <span className="truncate text-theme-text-tertiary">{tr("namespaces:")} {affinityTerm.namespaces.join(", ")}</span>
                  ) : null}
                </div>
                <div className="mt-1">
                  <MatchExpressions selector={affinityTerm.labelSelector} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 text-[length:var(--type-chrome)]">
      {requiredTerms.length > 0 ? (
        <div>
          <div className="mb-1 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">
            {tr("Node affinity · required")}
          </div>
          <div className="space-y-1">
            {requiredTerms.map((term: any, index: number) => (
              <div key={index} className="card-inner">
                <MatchExpressions selector={{ matchExpressions: term.matchExpressions, matchFields: term.matchFields }} />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {preferredTerms.length > 0 ? (
        <div>
          <div className="mb-1 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">
            {tr("Node affinity · preferred")}
          </div>
          <div className="space-y-1">
            {preferredTerms.map((term: any, index: number) => (
              <div key={index} className="card-inner flex flex-wrap items-center gap-2">
                <span className="badge-sm status-neutral">{tr("weight")} {term.weight}</span>
                <MatchExpressions selector={{ matchExpressions: term.preference?.matchExpressions, matchFields: term.preference?.matchFields }} />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {renderPodTerms(pod?.requiredDuringSchedulingIgnoredDuringExecution, "Pod affinity · required")}
      {renderPodTerms(pod?.preferredDuringSchedulingIgnoredDuringExecution, "Pod affinity · preferred")}
      {renderPodTerms(anti?.requiredDuringSchedulingIgnoredDuringExecution, "Pod anti-affinity · required")}
      {renderPodTerms(anti?.preferredDuringSchedulingIgnoredDuringExecution, "Pod anti-affinity · preferred")}

      {requiredTerms.length === 0 && preferredTerms.length === 0 && !pod && !anti ? (
        <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No affinity rules.")}</div>
      ) : null}
    </div>
  );
}

/** "observedGeneration" → "Observed Generation" for the flat status rows. */
function statusFieldLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function GenericOverview({ object, resource, onNavigate }: OverviewProps) {
  const status = (object.status ?? {}) as Record<string, unknown>;
  const metadata = object.metadata ?? {};
  const printerColumns = (resource.printerColumns ?? []) as Array<{
    name: string;
    jsonPath?: string;
    type?: string;
  }>;
  // Radar reads a status in a fixed order so the answer lands in the same
  // place on every custom resource; everything else follows alphabetically.
  const priority = [
    "phase",
    "state",
    "ready",
    "available",
    "replicas",
    "currentReplicas",
    "readyReplicas",
    "availableReplicas",
    "updatedReplicas",
    "observedGeneration",
    "message",
    "reason",
  ];
  const flatStatus = Object.entries(status)
    .filter(([, value]) => value === null || typeof value !== "object")
    .sort(([left], [right]) => {
      const leftIndex = priority.indexOf(left);
      const rightIndex = priority.indexOf(right);
      if (leftIndex >= 0 || rightIndex >= 0) {
        return (leftIndex >= 0 ? leftIndex : priority.length) - (rightIndex >= 0 ? rightIndex : priority.length);
      }
      return left.localeCompare(right);
    });
  const spec = (object.spec ?? {}) as Record<string, unknown>;
  const specPriority = [
    "replicas",
    "selector",
    "schedule",
    "suspend",
    "concurrencyPolicy",
    "parallelism",
    "completions",
    "backoffLimit",
    "image",
    "command",
    "args",
    "ports",
    "resources",
  ];
  const flatSpec = Object.entries(spec)
    .filter(([, value]) => value === null || typeof value !== "object")
    .sort(([left], [right]) => {
      const leftIndex = specPriority.indexOf(left);
      const rightIndex = specPriority.indexOf(right);
      if (leftIndex >= 0 || rightIndex >= 0) {
        return (leftIndex >= 0 ? leftIndex : specPriority.length) - (rightIndex >= 0 ? rightIndex : specPriority.length);
      }
      return left.localeCompare(right);
    });

  const bare = Object.keys(status).length === 0 && Object.keys(spec).length === 0;

  return (
    <div className="flex flex-col gap-4">
      <DetailSection title={tr("Summary")} icon={<Info />}>
        {bare ? (
          <div className="card-inner-lg">
            <div className="flex items-start gap-3">
              <FileSliders className="mt-0.5 h-5 w-5 shrink-0 text-theme-text-tertiary" />
              <div>
                <div className="text-[length:var(--type-body)] font-medium text-theme-text-secondary">{tr("Custom Resource")}</div>
                <div className="mt-1 text-[length:var(--type-chrome)] text-theme-text-tertiary">
                  {tr("This resource type doesn&apos;t have a dedicated view and reports no spec or status fields. Use the YAML tab for the full definition.")}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        <div className={cn("grid grid-cols-2 gap-2", bare && "mt-3")}>
          {[
            { label: "Kind", value: resource.kind },
            { label: "API version", value: resource.apiVersion },
            { label: "Namespace", value: metadata.namespace ?? "cluster-scoped" },
            { label: "Age", value: formatAge(metadata.creationTimestamp) },
          ].map((card) => (
            <div key={card.label} className="card-inner group min-w-0">
              <div className="text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-tertiary">{card.label}</div>
              <div className="mt-0.5 flex items-center gap-1">
                {card.label === "Age" ? (
                  <Tooltip
                    side="top"
                    content={
                      <div className="space-y-0.5">
                        <div className="text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-disabled">{tr("Created")}</div>
                        <div className="font-mono text-[length:var(--type-meta)] text-theme-text-primary">
                          {formatTimestamp(metadata.creationTimestamp)}
                        </div>
                      </div>
                    }
                  >
                    <div className="min-w-0 truncate font-mono text-[length:var(--type-body)] font-semibold text-theme-text-primary">
                      {card.value}
                    </div>
                  </Tooltip>
                ) : (
                  <div className="min-w-0 truncate font-mono text-[length:var(--type-body)] font-semibold text-theme-text-primary" title={card.value}>
                    {card.value}
                  </div>
                )}
                {card.value !== "–" ? (
                  <CopyIconButton text={card.value} label={`Copy ${card.label.toLowerCase()}`} />
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </DetailSection>

      <IntegrationSummary object={object} />

      <DetailSection title={tr("Details")} icon={<FileSliders />}>
        <PropertyList>
          <Property label="Name" value={metadata.name} copyable mono />
          <Property label="Namespace" value={metadata.namespace ?? "cluster-scoped"} copyable />
          <Property label="Created" value={formatTimestamp(metadata.creationTimestamp)} />
          <Property label="Labels" value={Object.keys(metadata.labels ?? {}).length} />
          <Property label="Annotations" value={Object.keys(metadata.annotations ?? {}).length} />
          <Property
            label="Owner"
            value={
              metadata.ownerReferences?.[0] ? (
                <ResourceLink
                  kind={metadata.ownerReferences[0].kind}
                  name={metadata.ownerReferences[0].name}
                  namespace={metadata.namespace}
                  onNavigate={onNavigate}
                />
              ) : (
                "–"
              )
            }
          />
        </PropertyList>
      </DetailSection>

      {printerColumns.length ? (
        <DetailSection title={tr("Printer columns")} icon={<Settings2 />} count={printerColumns.length}>
          <div className="overflow-hidden rounded-md border border-theme-border">
            {printerColumns.map((column) => {
              const value = column.jsonPath ? readJsonPath(object, column.jsonPath) : undefined;
              return (
                <div
                  key={column.name}
                  className="grid grid-cols-[140px_1fr] items-center border-b-subtle px-2 py-1 text-[length:var(--type-meta)] last:border-0"
                >
                  <span className="truncate text-theme-text-tertiary">{column.name}</span>
                  <span className="truncate font-mono text-theme-text-primary" title={String(value ?? "")}>
                    {value === undefined || value === null || value === ""
                      ? "–"
                      : typeof value === "object"
                        ? JSON.stringify(value)
                        : String(value)}
                  </span>
                </div>
              );
            })}
          </div>
        </DetailSection>
      ) : null}

      {status.conditions ? (
        <DetailSection title={tr("Conditions")} icon={<ShieldCheck />} count={(status.conditions as unknown[]).length}>
          <ConditionsList conditions={status.conditions as Array<Record<string, any>>} />
        </DetailSection>
      ) : null}

      <DetailSection
        title={tr("Specification")}
        icon={<Settings2 />}
        count={Object.keys(spec).length}
        defaultOpen={flatSpec.length <= 8}
      >
        {Object.keys(spec).length === 0 ? (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("This resource has no spec.")}</div>
        ) : flatSpec.length === 0 ? (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">
            {tr("Nested specification is available in")} <strong>{tr("Details")}</strong> {tr("and")} <strong>{tr("YAML")}</strong>.
          </div>
        ) : (
          <PropertyList>
            {flatSpec.map(([key, value]) => (
              <Property
                key={key}
                label={statusFieldLabel(key)}
                value={
                  typeof value === "boolean"
                    ? value
                      ? "Yes"
                      : "No"
                    : Array.isArray(value)
                      ? value.map((entry) => (typeof entry === "object" ? JSON.stringify(entry) : String(entry))).join(", ")
                      : String(value)
                }
                mono
              />
            ))}
          </PropertyList>
        )}
      </DetailSection>
      <DetailSection title={tr("Status")} icon={<Info />} count={flatStatus.length}>
        {Object.keys(status).length === 0 ? (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("This resource has no status fields.")}</div>
        ) : flatStatus.length === 0 ? (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">
            {tr("Nested status is available in")} <strong>{tr("Details")}</strong> {tr("and")} <strong>{tr("YAML")}</strong>.
          </div>
        ) : (
          <PropertyList>
            {flatStatus.map(([key, value]) => (
              <Property
                key={key}
                label={statusFieldLabel(key)}
                value={
                  typeof value === "boolean"
                    ? value
                      ? "Yes"
                      : "No"
                    : Array.isArray(value)
                      ? value.map((entry) => (typeof entry === "object" ? JSON.stringify(entry) : String(entry))).join(", ")
                      : String(value)
                }
                mono
              />
            ))}
          </PropertyList>
        )}
      </DetailSection>
    </div>
  );
}