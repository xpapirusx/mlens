import { HttpMethod, RequestContext } from "@kubernetes/client-node";
import net from "node:net";
import WebSocket from "ws";
import type { PortForwardInfo, PortForwardRequest } from "@shared/types";
import type { ClusterConnection } from "./session";
import { kubeRequest } from "./http";

interface ForwardHandle {
  info: PortForwardInfo;
  server: net.Server;
  sockets: Set<net.Socket>;
  tunnels: Set<WebSocket>;
  /** Coalesce concurrent target resolutions for a service-backed forward. */
  resolving?: Promise<string>;
}

function frame(channel: number, payload: Buffer): Buffer {
  return Buffer.concat([Buffer.from([channel]), payload]);
}

/**
 * Kubernetes WebSocket port-forward (v4.channel.k8s.io).
 *
 * A local loopback TCP listener is started for the requested local port. Every
 * accepted connection opens its own port-forward WebSocket, sends the 2-byte
 * target port header, and pipes bytes in both directions. No kubectl binary is
 * involved.
 */
export class PortForwardManager {
  private readonly forwards = new Map<string, ForwardHandle>();

  constructor(private readonly getConnection: (clusterId: string) => ClusterConnection) {}

  list(): PortForwardInfo[] {
    return [...this.forwards.values()].map((handle) => handle.info).sort((a, b) => b.startedAt - a.startedAt);
  }

  /**
   * A random loopback port that is free right now, for the dialog's default.
   * The start request still validates the port, so a port taken between the
   * suggestion and the click reports a clear error instead of silently moving.
   */
  async suggestPort(): Promise<number> {
    const randomPort = () => 30000 + Math.floor(Math.random() * (65355 - 30000 + 1));
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const port = randomPort();
      const server = net.createServer();
      const free = await new Promise<boolean>((resolve) => {
        server.once("error", () => resolve(false));
        server.listen(port, "127.0.0.1", () => resolve(true));
      });
      if (!free) {
        server.close();
        continue;
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
      return port;
    }
    throw new Error("Cannot find a free local port.");
  }

  async start(request: PortForwardRequest): Promise<PortForwardInfo> {
    const connection = this.getConnection(request.clusterId);
    const server = net.createServer();
    const explicitPort = request.localPort && request.localPort > 0 ? request.localPort : undefined;
    const randomPort = () => 30000 + Math.floor(Math.random() * (65355 - 30000 + 1));

    const listen = (port: number) =>
      new Promise<void>((resolve, reject) => {
        const onError = (error: NodeJS.ErrnoException) => {
          server.off("listening", onListening);
          reject(error);
        };
        const onListening = () => {
          server.off("error", onError);
          resolve();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, "127.0.0.1");
      });

    let attempts = 0;
    for (;;) {
      const port = explicitPort ?? randomPort();
      try {
        await listen(port);
        break;
      } catch (error) {
        attempts += 1;
        const code = (error as NodeJS.ErrnoException).code;
        if (explicitPort || code !== "EADDRINUSE" || attempts >= 12) {
          throw new Error(`Cannot listen on 127.0.0.1:${port}: ${(error as Error).message}`);
        }
      }
    }

    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("Cannot determine the local port.");
    }

    const info: PortForwardInfo = {
      id: `pf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      clusterId: request.clusterId,
      namespace: request.namespace,
      pod: request.pod,
      ...(request.service ? { service: request.service } : {}),
      remotePort: request.remotePort,
      localPort: address.port,
      startedAt: Date.now(),
    };

    const handle: ForwardHandle = { info, server, sockets: new Set(), tunnels: new Set() };
    this.forwards.set(info.id, handle);

    server.on("connection", (socket) => {
      handle.sockets.add(socket);
      socket.on("close", () => handle.sockets.delete(socket));
      void this.openTunnel(connection, handle, socket).catch((error) => {
        socket.destroy(error instanceof Error ? error : undefined);
      });
    });

    return info;
  }

  private async openTunnel(
    connection: ClusterConnection,
    handle: ForwardHandle,
    socket: net.Socket,
  ): Promise<void> {
    const cluster = connection.kc.getCurrentCluster();
    if (!cluster) throw new Error("Cluster has no API server.");

    // A Service-backed forward resolves the current pod on every new local
    // connection, so a rolling update only drops in-flight connections; the
    // listener and the next request go to the replacement pod.
    const pod = await this.resolveTarget(connection, handle);

    const apiUrl = new URL(cluster.server);
    apiUrl.pathname = `/api/v1/namespaces/${encodeURIComponent(handle.info.namespace)}/pods/${encodeURIComponent(pod)}/portforward`;
    apiUrl.search = new URLSearchParams({ ports: String(handle.info.remotePort) }).toString();

    // RequestContext only accepts absolute http(s) URLs; build the WebSocket URL
    // from the same path afterwards.
    const context = new RequestContext(apiUrl.toString(), HttpMethod.GET);
    await connection.kc.applySecurityAuthentication(context);
    const headers = context.getHeaders();
    const agent = context.getAgent();

    const wsUrl = new URL(apiUrl.toString());
    wsUrl.protocol = wsUrl.protocol === "https:" ? "wss:" : "ws:";
    const tunnel = new WebSocket(wsUrl.toString(), ["v4.channel.k8s.io"], { headers, agent });
    handle.tunnels.add(tunnel);

    const portHeaderStripped = [false, false];

    tunnel.on("open", () => {
      // The API server sends the port handshake; the client only sends payload
      // frames on channel 0.
      socket.on("data", (chunk) => {
        if (tunnel.readyState === WebSocket.OPEN) tunnel.send(frame(0, Buffer.from(chunk)));
      });
    });

    tunnel.on("message", (raw: Buffer | ArrayBuffer | Buffer[]) => {
      const data = Buffer.isBuffer(raw) ? raw : Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw);
      if (data.length < 1) return;
      const channel = data[0];
      let payload = data.subarray(1);
      if ((channel === 0 || channel === 1) && !portHeaderStripped[channel] && payload.length >= 2) {
        payload = payload.subarray(2);
        portHeaderStripped[channel] = true;
      }
      if (channel === 0) {
        if (payload.length > 0) socket.write(payload);
      } else if (channel === 1) {
        const message = payload.toString("utf8").trim();
        if (message) socket.destroy(new Error(message));
      }
    });

    tunnel.on("error", (error) => {
      socket.destroy(error);
    });

    tunnel.on("close", () => {
      handle.tunnels.delete(tunnel);
      socket.end();
    });

    socket.on("error", () => tunnel.close());
    socket.on("close", () => tunnel.close());
  }

  /**
   * Resolve the pod a service-backed forward should hit. Pod-only forwards
   * keep their original target; service-backed ones verify it is still running
   * and otherwise pick a ready endpoint (EndpointSlice first, Service selector
   * as a fallback). The resolved name is written back to `info` so the panel
   * shows the pod that is actually receiving traffic.
   */
  private resolveTarget(connection: ClusterConnection, handle: ForwardHandle): Promise<string> {
    if (!handle.info.service) return Promise.resolve(handle.info.pod);
    if (handle.resolving) return handle.resolving;
    const promise = this.resolveServiceTarget(connection, handle).finally(() => {
      handle.resolving = undefined;
    });
    handle.resolving = promise;
    return promise;
  }

  private async resolveServiceTarget(
    connection: ClusterConnection,
    handle: ForwardHandle,
  ): Promise<string> {
    const { namespace, service, pod } = handle.info;
    if (await this.podRunning(connection, namespace, pod)) return pod;

    const replacement = await this.findServicePod(connection, namespace, service!);
    if (!replacement) {
      throw new Error(
        `No running pod backs service/${service} in ${namespace}; the forward will retry on the next connection.`,
      );
    }
    handle.info.pod = replacement;
    return replacement;
  }

  private async podRunning(
    connection: ClusterConnection,
    namespace: string,
    pod: string,
  ): Promise<boolean> {
    try {
      const current = await kubeRequest<{
        metadata?: { deletionTimestamp?: string };
        status?: { phase?: string };
      }>(
        connection.kc,
        `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(pod)}`,
        { kind: "details" },
      );
      return current.status?.phase === "Running" && !current.metadata?.deletionTimestamp;
    } catch {
      return false;
    }
  }

  private async findServicePod(
    connection: ClusterConnection,
    namespace: string,
    service: string,
  ): Promise<string | null> {
    // EndpointSlices cover selectorless services and named target ports.
    try {
      const slices = await kubeRequest<{
        items?: Array<{
          endpoints?: Array<{
            conditions?: { ready?: boolean };
            targetRef?: { kind?: string; name?: string };
          }>;
        }>;
      }>(
        connection.kc,
        `/apis/discovery.k8s.io/v1/namespaces/${encodeURIComponent(namespace)}/endpointslices`,
        { query: { labelSelector: `kubernetes.io/service-name=${service}` }, kind: "lists" },
      );
      for (const slice of slices.items ?? []) {
        for (const endpoint of slice.endpoints ?? []) {
          if (endpoint.conditions?.ready === false) continue;
          if (endpoint.targetRef?.kind === "Pod" && endpoint.targetRef.name) {
            return endpoint.targetRef.name;
          }
        }
      }
    } catch {
      // Discovery is optional on older clusters; fall back to the selector.
    }

    try {
      const definition = await kubeRequest<{ spec?: { selector?: Record<string, string> } }>(
        connection.kc,
        `/api/v1/namespaces/${encodeURIComponent(namespace)}/services/${encodeURIComponent(service)}`,
        { kind: "details" },
      );
      const selector = Object.entries(definition.spec?.selector ?? {})
        .map(([key, value]) => `${key}=${value}`)
        .join(",");
      if (!selector) return null;
      const pods = await kubeRequest<{
        items?: Array<{ metadata?: { name?: string; deletionTimestamp?: string }; status?: { phase?: string } }>;
      }>(connection.kc, `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods`, {
        query: { labelSelector: selector },
        kind: "lists",
      });
      const candidate = (pods.items ?? []).find(
        (entry) => entry.status?.phase === "Running" && !entry.metadata?.deletionTimestamp,
      );
      return candidate?.metadata?.name ?? null;
    } catch {
      return null;
    }
  }

  stopCluster(clusterId: string): void {
    for (const [id, handle] of this.forwards) {
      if (handle.info.clusterId === clusterId) this.stop(id);
    }
  }

  stop(id: string): void {
    const handle = this.forwards.get(id);
    if (!handle) return;
    for (const socket of handle.sockets) socket.destroy();
    for (const tunnel of handle.tunnels) tunnel.close();
    handle.server.close();
    this.forwards.delete(id);
  }

  closeAll(): void {
    for (const id of [...this.forwards.keys()]) this.stop(id);
  }
}
