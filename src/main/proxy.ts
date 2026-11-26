import type { AppSettings, ClusterId, ProxyMode } from "@shared/types";
import type { KubeConfig } from "@kubernetes/client-node";

/**
 * Outbound proxy resolution for Kubernetes traffic. `@kubernetes/client-node`
 * already supports `cluster.proxyUrl` (HTTP, HTTPS and SOCKS) and uses it for
 * REST, logs, exec/attach and the port-forward WebSocket, so applying the URL
 * to the isolated KubeConfig covers every transport.
 */

export interface EffectiveProxy {
  mode: ProxyMode;
  url: string;
  username: string;
  password: string;
  allowUntrustedCAs: boolean;
}

/** Per-cluster fields win over the global ones; `mode: "none"` disables. */
export function effectiveProxySettings(settings: AppSettings, clusterId: ClusterId): EffectiveProxy {
  const perCluster = settings.clusterProxies?.[clusterId];
  const mode = perCluster?.mode ?? settings.proxyMode ?? "none";
  return {
    mode,
    url: (perCluster?.url ?? settings.proxyUrl ?? "").trim(),
    username: perCluster?.username ?? settings.proxyUsername ?? "",
    password: perCluster?.password ?? settings.proxyPassword ?? "",
    allowUntrustedCAs: perCluster?.allowUntrustedCAs ?? settings.allowUntrustedCAs ?? false,
  };
}

/**
 * Build a proxy URL the client understands. A missing scheme defaults to
 * `http://`; credentials are URL-encoded. Returns undefined when no proxy is
 * configured. Invalid URLs throw so the connect screen can explain the typo.
 */
export function buildProxyUrl(url: string, username?: string, password?: string): string | undefined {
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error(`Invalid proxy URL: ${url}`);
  }
  const protocol = parsed.protocol.toLowerCase();
  if (!["http:", "https:", "socks:", "socks5:", "socks5h:"].includes(protocol)) {
    throw new Error(`Unsupported proxy scheme "${protocol}" — use http, https or socks5.`);
  }
  if (!parsed.hostname) throw new Error(`Invalid proxy URL: ${url}`);
  if (username) parsed.username = username;
  if (password) parsed.password = password;
  return parsed.toString().replace(/\/$/, "");
}

/** Chromium PAC result (`PROXY host:port; DIRECT`) → a proxy URL. */
export function proxyFromPacResult(result: string): string | undefined {
  for (const entry of result.split(";")) {
    const [kind, host] = entry.trim().split(/\s+/);
    if (!kind || kind === "DIRECT" || !host) continue;
    if (kind === "PROXY") return `http://${host}`;
    if (kind === "HTTPS") return `https://${host}`;
    if (kind.startsWith("SOCKS")) return `socks5://${host}`;
  }
  return undefined;
}

async function resolveSystemProxy(targetUrl: string): Promise<string | undefined> {
  try {
    type ProxySession = { defaultSession: { resolveProxy: (url: string) => Promise<string> } };
    const module = (await import("electron")) as unknown as {
      default?: { session: ProxySession };
      session?: ProxySession;
    };
    const electron = module.default ?? module;
    if (!electron.session) return undefined;
    const pac = await electron.session.defaultSession.resolveProxy(targetUrl);
    return proxyFromPacResult(pac);
  } catch {
    // No Electron session (unit tests) or PAC failure: fall back to direct.
    return undefined;
  }
}

/** The final proxy URL for one cluster, resolving the system PAC if needed. */
export async function resolveProxyUrl(
  settings: AppSettings,
  clusterId: ClusterId,
  targetUrl: string,
): Promise<string | undefined> {
  const proxy = effectiveProxySettings(settings, clusterId);
  if (proxy.mode !== "manual" && proxy.mode !== "system") return undefined;
  const resolved = proxy.mode === "system" ? await resolveSystemProxy(targetUrl) : proxy.url;
  if (!resolved) return undefined;
  return buildProxyUrl(resolved, proxy.username, proxy.password);
}

/**
 * Apply the proxy and TLS override to the isolated KubeConfig. Nothing is
 * changed when no proxy/override is configured, preserving `proxy-url` and
 * `insecure-skip-tls-verify` that the kubeconfig itself declares.
 */
export async function applyConnectionProxy(
  kc: KubeConfig,
  settings: AppSettings,
  clusterId: ClusterId,
): Promise<void> {
  const cluster = kc.getCurrentCluster();
  if (!cluster) return;
  const proxy = effectiveProxySettings(settings, clusterId);
  const mutable = cluster as { proxyUrl?: string; skipTLSVerify?: boolean };
  const proxyUrl = await resolveProxyUrl(settings, clusterId, cluster.server);
  if (proxyUrl) mutable.proxyUrl = proxyUrl;
  if (proxy.allowUntrustedCAs) mutable.skipTLSVerify = true;
}
