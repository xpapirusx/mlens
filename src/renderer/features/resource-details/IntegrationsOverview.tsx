import {
  Activity,
  Database,
  FileWarning,
  GitBranch,
  Layers,
  Lock,
  Network,
  Route,
  ShieldCheck,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { DetailSection, Property, PropertyList } from "./DetailSections";
import { cn } from "../../lib/cn";

type AnyObject = Record<string, any>;

const asList = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/**
 * Radar-style integration cards for the stacks mLens discovers but otherwise
 * shows as generic custom resources: Istio, Traefik, Contour, Knative,
 * Kyverno, Trivy and Velero. The generic Details/Specification/Status sections
 * remain below; this block surfaces the fields an operator actually reads.
 */
export function IntegrationSummary({ object }: { object: AnyObject }) {
  const apiVersion = String(object.apiVersion ?? "");
  const group = apiVersion.includes("/") ? apiVersion.split("/")[0] : "";
  const kind = String(object.kind ?? "");
  const family = integrationFamily(group);
  if (!family) return null;

  const spec = (object.spec ?? {}) as AnyObject;
  const status = (object.status ?? {}) as AnyObject;
  const rows: Array<{ label: string; value: ReactNode; mono?: boolean }> = [];
  const sections: ReactNode[] = [];

  const push = (label: string, value: ReactNode, mono = false) => {
    if (value === undefined || value === null || value === "") return;
    rows.push({ label, value, mono });
  };
  const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
  const text = (value: unknown): string =>
    typeof value === "string" ? value : typeof value === "number" ? String(value) : "";

  if (family === "istio") {
    switch (kind) {
      case "VirtualService":
        push("Hosts", list(spec.hosts).join(", ") || "–", true);
        push("Gateways", list(spec.gateways).join(", ") || "mesh", true);
        push("Exported to", list(spec.exportTo).join(", ") || "–", true);
        sections.push(
          rowsSection(
            "Routes",
            Route,
            "HTTP routes",
            list(spec.http).map((route: AnyObject, index: number) => ({
              title: `HTTP ${index + 1}`,
              detail: [
                route.match
                  ? list(route.match)
                      .map((match: AnyObject) =>
                        [
                          match.uri?.prefix ? `prefix ${match.uri.prefix}` : "",
                          match.uri?.exact ? `exact ${match.uri.exact}` : "",
                          match.uri?.regex ? `regex ${match.uri.regex}` : "",
                          match.authority ? `host ${match.authority}` : "",
                        ]
                          .filter(Boolean)
                          .join(", "),
                      )
                      .join("; ")
                  : "any request",
                list(route.route)
                  .map((destination: AnyObject) => {
                    const host = destination.destination?.host ?? "?";
                    const port = destination.destination?.port?.number ?? "";
                    const weight = destination.weight !== undefined ? ` ${destination.weight}%` : "";
                    return `${host}${port ? `:${port}` : ""}${weight}`;
                  })
                  .join(", ") || "no destination",
              ]
                .filter(Boolean)
                .join(" → "),
            })),
          ),
        );
        if (list(spec.tcp).length) sections.push(protocolSection("TCP routes", spec.tcp));
        if (list(spec.tls).length) sections.push(protocolSection("TLS routes", spec.tls));
        break;
      case "DestinationRule":
        push("Host", text(spec.host), true);
        push("Load balancer", text(spec.trafficPolicy?.loadBalancer?.simple), true);
        push(
          "Subsets",
          list(spec.subsets)
            .map((subset: AnyObject) => subset.name)
            .filter(Boolean)
            .join(", ") || "–",
          true,
        );
        if (spec.trafficPolicy?.outlierDetection) {
          push("Outlier detection", `${spec.trafficPolicy.outlierDetection.consecutive5xxErrors ?? "?"} 5xx`, true);
        }
        if (spec.trafficPolicy?.connectionPool) {
          push("Connection pool", JSON.stringify(spec.trafficPolicy.connectionPool), true);
        }
        break;
      case "Gateway":
        push("Selector", labels(spec.selector), true);
        sections.push(
          rowsSection(
            "Servers",
            Route,
            "listeners",
            list(spec.servers).map((server: AnyObject, index: number) => ({
              title: `Server ${index + 1}`,
              detail: [
                `${server.port?.number ?? "?"}/${server.port?.protocol ?? "TCP"}`,
                list(server.hosts).join(", ") || "no hosts",
                server.tls ? `TLS ${server.tls.mode ?? "SIMPLE"}` : "",
              ]
                .filter(Boolean)
                .join(" · "),
            })),
          ),
        );
        break;
      case "ServiceEntry":
        push("Hosts", list(spec.hosts).join(", "), true);
        push("Location", text(spec.location) || "MESH_EXTERNAL", true);
        push("Resolution", text(spec.resolution) || "NONE", true);
        sections.push(
          rowsSection(
            "Ports & endpoints",
            Network,
            "targets",
            [
              ...list(spec.ports).map((port: AnyObject) => ({
                title: `${port.number ?? "?"}/${port.protocol ?? "TCP"}`,
                detail: port.name ? `name ${port.name}` : "",
              })),
              ...list(spec.endpoints).map((endpoint: AnyObject) => ({
                title: endpoint.address ?? "endpoint",
                detail: list(endpoint.ports).map((port: AnyObject) => `${port.number}/${port.protocol ?? "TCP"}`).join(", "),
              })),
            ],
          ),
        );
        break;
      case "PeerAuthentication":
        push("Selector", labels(spec.selector), true);
        push("mTLS mode", text(spec.mtls?.mode) || "UNSET", true);
        push("Port-level mTLS", JSON.stringify(spec.portLevelMtls ?? {}), true);
        break;
      case "RequestAuthentication":
        push("Selector", labels(spec.selector), true);
        sections.push(
          rowsSection(
            "JWT rules",
            Lock,
            "issuers",
            list(spec.jwtRules).map((rule: AnyObject, index: number) => ({
              title: rule.issuer ?? `rule ${index + 1}`,
              detail: rule.jwksUri ?? "",
            })),
          ),
        );
        break;
      case "AuthorizationPolicy":
        push("Selector", labels(spec.selector), true);
        push("Action", text(spec.action) || "ALLOW", true);
        sections.push(
          rowsSection(
            "Rules",
            ShieldCheck,
            "conditions",
            list(spec.rules).map((rule: AnyObject, index: number) => ({
              title: `Rule ${index + 1}`,
              detail: [
                list(rule.from).length ? `from ${list(rule.from).length}` : "",
                list(rule.to).length ? `to ${list(rule.to).length}` : "",
                list(rule.when).length ? `when ${list(rule.when).length}` : "",
              ]
                .filter(Boolean)
                .join(" · ") || "any request",
            })),
          ),
        );
        break;
      default:
        push("Host", text(spec.host), true);
        break;
    }
  } else if (family === "traefik") {
    switch (kind) {
      case "IngressRoute":
      case "IngressRouteTCP":
      case "IngressRouteUDP":
        push("Entry points", list(spec.entryPoints).join(", ") || "–", true);
        if (spec.tls) push("TLS", text(spec.tls.secretName) || "enabled", true);
        sections.push(
          rowsSection(
            "Routes",
            Route,
            "rules",
            list(spec.routes).map((route: AnyObject, index: number) => ({
              title: `Route ${index + 1}`,
              detail: [
                route.match ?? route.kind ?? "",
                list(route.services)
                  .map((service: AnyObject) => {
                    const port = service.port ?? service.namespace;
                    return `${service.name ?? "?"}${port !== undefined ? `:${port}` : ""}${
                      service.weight !== undefined ? ` ${service.weight}%` : ""
                    }`;
                  })
                  .join(", ") || "no services",
                list(route.middlewares).join(", "),
              ]
                .filter(Boolean)
                .join(" · "),
            })),
          ),
        );
        break;
      case "Middleware":
      case "MiddlewareTCP":
        push("Type", Object.keys(spec).find((key) => key !== "protocols") ?? "–", true);
        push("Configuration", JSON.stringify(spec), true);
        break;
      case "TraefikService":
        sections.push(
          rowsSection(
            "Services",
            Layers,
            "backends",
            [
              ...list(spec.weighted?.services).map((service: AnyObject) => ({
                title: `${service.name ?? "?"}${service.port ? `:${service.port}` : ""}`,
                detail: service.weight !== undefined ? `${service.weight}%` : "",
              })),
              ...list(spec.mirroring?.services).map((service: AnyObject) => ({
                title: `${service.name ?? "?"}${service.port ? `:${service.port}` : ""}`,
                detail: "mirror",
              })),
            ],
          ),
        );
        break;
      case "TLSOption":
        push("Min TLS version", text(spec.minVersion) || "–", true);
        push("Cipher suites", list(spec.cipherSuites).join(", ") || "–", true);
        push("SNI strict", spec.sniStrict ? "Yes" : "No", true);
        break;
      case "TLSStore":
      case "ServersTransport":
      case "ServersTransportTCP":
        push("Configuration", JSON.stringify(spec), true);
        break;
      default:
        break;
    }
  } else if (family === "contour") {
    push("FQDN", text(spec.virtualhost?.fqdn), true);
    push("TLS secret", text(spec.virtualhost?.tls?.secretName), true);
    push("Status", text(status.currentStatus) || "–", true);
    push("Description", text(status.description));
    sections.push(
      rowsSection(
        "Routes",
        Route,
        "conditions",
        list(spec.virtualhost?.routes).map((route: AnyObject, index: number) => ({
          title: `Route ${index + 1}`,
          detail: [
            list(route.conditions).length ? `${list(route.conditions).length} conditions` : "any request",
            list(route.services)
              .map((service: AnyObject) => `${service.name ?? "?"}:${service.port ?? "?"}`)
              .join(", ") || "no services",
          ].join(" · "),
        })),
      ),
    );
    if (list(spec.includes).length) {
      sections.push(
        rowsSection(
          "Includes",
          Layers,
          "delegated proxies",
          list(spec.includes).map((include: AnyObject) => ({
            title: include.name ?? "include",
            detail: [include.namespace, include.conditions ? "conditions" : ""].filter(Boolean).join(" · "),
          })),
        ),
      );
    }
  } else if (family === "knative") {
    switch (kind) {
      case "Service":
        push("URL", text(status.url), true);
        push("Latest ready revision", text(status.latestReadyRevisionName), true);
        push("Latest created revision", text(status.latestCreatedRevisionName), true);
        sections.push(trafficSection(spec.traffic));
        break;
      case "Configuration":
        push("Latest ready revision", text(status.latestReadyRevisionName), true);
        push("Latest created revision", text(status.latestCreatedRevisionName), true);
        push("Generation", text(status.observedGeneration), true);
        break;
      case "Revision":
        push("Image", text(spec.image) || text(status.imageDigest), true);
        push("Service account", text(spec.serviceAccountName), true);
        push("Concurrency", text(spec.containerConcurrency), true);
        break;
      case "Route":
        push("URL", text(status.url), true);
        sections.push(trafficSection(spec.traffic));
        break;
      case "DomainMapping":
        push("DNS", text(spec.ref?.name), true);
        push("URL", text(status.url), true);
        break;
      case "Broker":
        push("Class", text(spec.config?.kind) || "MTChannelBasedBroker", true);
        push("Delivery", text(spec.delivery?.retry) || "default", true);
        break;
      case "Trigger":
        push("Broker", text(spec.broker), true);
        push("Filter", JSON.stringify(spec.filter?.attributes ?? {}), true);
        push("Subscriber", text(spec.subscriber?.ref?.name) || text(spec.subscriber?.uri), true);
        break;
      case "Channel":
        push("Channel template", text(spec.channelTemplateRef?.name), true);
        break;
      case "Subscription":
        push("Channel", text(spec.channel?.name), true);
        push("Subscriber", text(spec.subscriber?.ref?.name) || text(spec.subscriber?.uri), true);
        break;
      case "PingSource":
        push("Schedule", text(spec.schedule), true);
        push("Sink", text(spec.sink?.ref?.name) || text(spec.sink?.uri), true);
        break;
      case "ApiServerSource":
        push("Mode", text(spec.mode), true);
        push("Sink", text(spec.sink?.ref?.name) || text(spec.sink?.uri), true);
        break;
      case "ContainerSource":
        push("Image", text(spec.template?.spec?.containers?.[0]?.image), true);
        push("Sink", text(spec.sink?.ref?.name) || text(spec.sink?.uri), true);
        break;
      case "SinkBinding":
        push("Subject", text(spec.subject?.name), true);
        push("Sink", text(spec.sink?.ref?.name) || text(spec.sink?.uri), true);
        break;
      case "Sequence":
      case "Parallel":
        push("Steps", text(list(spec.steps).length), true);
        push("Reply", text(spec.reply?.ref?.name) || text(spec.reply?.uri), true);
        break;
      default:
        break;
    }
  } else if (family === "kyverno") {
    if (kind === "Policy" || kind === "ClusterPolicy") {
      push("Rules", String(list(spec.rules).length), true);
      push("Background", spec.background === false ? "No" : "Yes", true);
      push("Validation failure action", text(spec.validationFailureAction) || "Audit", true);
      sections.push(
        rowsSection(
          "Rules",
          ShieldCheck,
          "match / mutate / validate",
          list(spec.rules).map((rule: AnyObject) => ({
            title: rule.name ?? "rule",
            detail: [
              rule.match?.resources?.kinds ? `match ${list(rule.match.resources.kinds).join(", ")}` : "",
              rule.validate ? `validate ${rule.validate.failureAction ?? "Audit"}` : "",
              rule.mutate ? "mutate" : "",
              rule.generate ? "generate" : "",
              rule.background === false ? "foreground only" : "",
            ]
              .filter(Boolean)
              .join(" · "),
          })),
        ),
      );
    } else if (kind === "PolicyReport" || kind === "ClusterPolicyReport") {
      const summary = (object.results ?? object.summary ?? {}) as AnyObject;
      push("Pass", text(summary.pass), true);
      push("Fail", text(summary.fail), true);
      push("Warn", text(summary.warn), true);
      push("Error", text(summary.error), true);
      push("Skip", text(summary.skip), true);
      sections.push(reportResults(object, "Policy results"));
    }
  } else if (family === "trivy") {
    const report = (object.report ?? {}) as AnyObject;
    const artifact = (report.artifact ?? {}) as AnyObject;
    const registry = (report.registry ?? {}) as AnyObject;
    if (artifact.repository) {
      push("Artifact", `${registry.server ? `${registry.server}/` : ""}${artifact.repository}`, true);
    }
    if (artifact.tag) push("Tag", text(artifact.tag), true);
    if (report.os?.family) push("OS", `${report.os.family} ${report.os.name ?? ""}`.trim(), true);
    if (report.scanner?.name) push("Scanner", `${report.scanner.name} ${report.scanner.version ?? ""}`.trim(), true);
    const summary = (report.summary ?? {}) as AnyObject;
    const counts = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"].filter(
      (key) => summary[key] !== undefined,
    );
    if (counts.length) {
      rows.push({
        label: "Findings",
        value: (
          <span className="flex flex-wrap gap-1">
            {counts.map((key) => (
              <span
                key={key}
                className={cn(
                  "badge-sm font-mono",
                  key === "CRITICAL" || key === "HIGH"
                    ? "status-error"
                    : key === "MEDIUM"
                      ? "status-warning"
                      : "status-neutral",
                )}
              >
                {key}: {String(summary[key])}
              </span>
            ))}
          </span>
        ),
      });
    }
    if (list(report.vulnerabilities).length) {
      sections.push(
        rowsSection(
          "Vulnerabilities",
          FileWarning,
          "top findings",
          list(report.vulnerabilities)
            .slice(0, 12)
            .map((vulnerability: AnyObject) => ({
              title: vulnerability.vulnerabilityID ?? "vulnerability",
              detail: [
                vulnerability.severity,
                vulnerability.pkgName,
                vulnerability.installedVersion
                  ? `installed ${vulnerability.installedVersion}`
                  : "",
                vulnerability.fixedVersion ? `fixed ${vulnerability.fixedVersion}` : "",
                vulnerability.title,
              ]
                .filter(Boolean)
                .join(" · "),
            })),
        ),
      );
    }
    if (list(report.checks).length) {
      sections.push(
        rowsSection(
          "Checks",
          ShieldCheck,
          "assessment",
          list(report.checks).slice(0, 16).map((check: AnyObject) => ({
            title: check.title ?? check.id ?? "check",
            detail: [
              check.severity,
              check.success === true ? "pass" : check.success === false ? "fail" : "",
              check.category,
            ]
              .filter(Boolean)
              .join(" · "),
          })),
        ),
      );
    }
    if (list(report.secrets).length) {
      sections.push(
        rowsSection(
          "Exposed secrets",
          Lock,
          "findings",
          list(report.secrets).map((secret: AnyObject) => ({
            title: secret.ruleID ?? secret.title ?? "secret",
            detail: [secret.severity, secret.target, secret.category].filter(Boolean).join(" · "),
          })),
        ),
      );
    }
    if (report.bomFormat || list(report.components).length) {
      push("SBOM format", `${text(report.bomFormat)} ${text(report.specVersion ?? report.spdxVersion ?? "")}`.trim(), true);
      push("Components", String(list(report.components).length || list(report.packages).length), true);
    }
  } else if (family === "velero") {
    switch (kind) {
      case "Backup":
        push("Phase", text(status.phase), true);
        push("Storage location", text(spec.storageLocation) || "default", true);
        push("Expiration", text(status.expiration), true);
        push("Included namespaces", list(spec.includedNamespaces).join(", ") || "all", true);
        push("Excluded namespaces", list(spec.excludedNamespaces).join(", ") || "–", true);
        push("Errors", text(status.errors) || "0", true);
        push("Warnings", text(status.warnings) || "0", true);
        break;
      case "Restore":
        push("Phase", text(status.phase), true);
        push("Backup", text(spec.backupName), true);
        push("Errors", text(status.errors) || "0", true);
        push("Warnings", text(status.warnings) || "0", true);
        break;
      case "Schedule":
        push("Schedule", text(spec.schedule), true);
        push("Paused", spec.paused ? "Yes" : "No", true);
        push("Last backup", text(status.lastBackupStatus) || "–", true);
        push("Last backup time", text(status.lastBackup), true);
        push("TTL", text(spec.template?.ttl), true);
        break;
      case "BackupStorageLocation":
        push("Provider", text(spec.provider), true);
        push("Bucket", text(spec.objectStorage?.bucket), true);
        push("Phase", text(status.phase), true);
        push("Access mode", text(spec.accessMode) || "ReadWrite", true);
        push("Last validation", text(status.lastValidationTime), true);
        push("Message", text(status.message));
        break;
      case "VolumeSnapshotLocation":
        push("Provider", text(spec.provider), true);
        push("Configuration", JSON.stringify(spec.config ?? {}), true);
        break;
      default:
        push("Phase", text(status.phase), true);
        break;
    }
    if (status.progress) {
      push("Progress", `${status.progress.itemsBackedUp ?? 0} items processed`, true);
    }
  }

  const icon =
    family === "istio" || family === "traefik" || family === "contour"
      ? Route
      : family === "knative"
        ? Zap
        : family === "kyverno"
          ? ShieldCheck
          : family === "trivy"
            ? FileWarning
            : family === "velero"
              ? Database
              : GitBranch;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="badge-sm status-info flex items-center gap-1">
          {icon ? <IconLike icon={icon} /> : null}
          {integrationLabel(family)}
        </span>
        <span className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
          {apiVersion} · {kind}
        </span>
      </div>
      {rows.length ? (
        <DetailSection id="integration-summary" label="Integration summary" title={`${integrationLabel(family)} summary`} icon={<Activity />}>
          <PropertyList>
            {rows.map((row) => (
              <Property key={row.label} label={row.label} value={row.value} mono={row.mono} />
            ))}
          </PropertyList>
        </DetailSection>
      ) : null}
      {sections}
    </div>
  );
}

function rowsSection(
  title: string,
  icon: LucideIcon,
  subtitle: string,
  rows: Array<{ title: string; detail?: string }>,
) {
  if (!rows.length) return null;
  return (
    <DetailSection title={title} icon={<IconLike icon={icon} />} count={rows.length}>
      <div className="space-y-1">
        <div className="text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-tertiary">
          {subtitle}
        </div>
        <div className="overflow-hidden rounded-md border border-theme-border">
          {rows.map((row, index) => (
            <div
              key={`${row.title}-${index}`}
              className="border-b-subtle px-2.5 py-1.5 text-[length:var(--type-meta)] last:border-0"
            >
              <div className="truncate font-mono text-theme-text-primary" title={row.title}>
                {row.title}
              </div>
              {row.detail ? (
                <div className="mt-0.5 break-words text-theme-text-tertiary" title={row.detail}>
                  {row.detail}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </DetailSection>
  );
}

function protocolSection(title: string, routes: any[]) {
  return rowsSection(
    title,
    Route,
    "routes",
    routes.map((route: AnyObject, index: number) => ({
      title: `${title} ${index + 1}`,
      detail: asList(route.route)
        .map((destination: AnyObject) => {
          const host = destination.destination?.host ?? "?";
          const port = destination.destination?.port?.number ?? "";
          return `${host}${port ? `:${port}` : ""}`;
        })
        .join(", "),
    })),
  );
}

function trafficSection(traffic: any) {
  const targets = asList(traffic);
  if (!targets.length) return null;
  return rowsSection(
    "Traffic",
    Activity,
    "revision split",
    targets.map((target: AnyObject, index: number) => ({
      title: target.revisionName ?? target.tag ?? `target ${index + 1}`,
      detail: [
        target.percent !== undefined ? `${target.percent}%` : "",
        target.latestRevision ? "latest revision" : "",
        target.tag ? `tag ${target.tag}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    })),
  );
}

function reportResults(object: AnyObject, title: string) {
  const results = Array.isArray(object.results) ? object.results : [];
  return rowsSection(
    title,
    ShieldCheck,
    "findings",
    results.slice(0, 20).map((result: AnyObject) => ({
      title: [result.policy, result.rule].filter(Boolean).join(" / ") || "result",
      detail: [
        result.result,
        result.severity,
        result.message,
        result.resources?.[0]
          ? `${result.resources[0].kind ?? ""}/${result.resources[0].name ?? ""}`
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
    })),
  );
}

function labels(selector: AnyObject | undefined): string {
  if (!selector) return "–";
  const source = (selector.matchLabels as AnyObject | undefined) ?? selector;
  return (
    Object.entries(source)
      .filter(([, value]) => typeof value !== "object")
      .map(([key, value]) => `${key}=${value}`)
      .join(", ") || "–"
  );
}

function IconLike({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon className="h-3.5 w-3.5" />;
}

function integrationFamily(group: string): IntegrationFamily | null {
  if (group === "networking.istio.io" || group === "security.istio.io" || group.endsWith(".istio.io")) {
    return "istio";
  }
  if (group === "traefik.io" || group === "traefik.containo.us") return "traefik";
  if (group === "projectcontour.io") return "contour";
  if (group === "knative.dev" || group.endsWith(".knative.dev")) return "knative";
  if (group === "kyverno.io" || group === "wgpolicyk8s.io" || group.endsWith(".kyverno.io")) return "kyverno";
  if (group === "aquasecurity.github.io") return "trivy";
  if (group === "velero.io") return "velero";
  return null;
}

type IntegrationFamily = "istio" | "traefik" | "contour" | "knative" | "kyverno" | "trivy" | "velero";

function integrationLabel(family: IntegrationFamily): string {
  switch (family) {
    case "istio":
      return "Istio";
    case "traefik":
      return "Traefik";
    case "contour":
      return "Contour";
    case "knative":
      return "Knative";
    case "kyverno":
      return "Kyverno";
    case "trivy":
      return "Trivy";
    case "velero":
      return "Velero";
  }
}
