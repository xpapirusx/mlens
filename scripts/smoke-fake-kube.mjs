#!/usr/bin/env node
/**
 * Tiny fake Kubernetes API for UI smoke tests (no real cluster required).
 *
 *   node scripts/smoke-fake-kube.mjs [--port 18443] [--slow-discovery 2500]
 *
 * `--slow-discovery` delays the discovery endpoints so the "workspace opens
 * before discovery" path can be tested.
 *
 * Point a kubeconfig at http://127.0.0.1:<port> (no TLS) with
 * `insecure-skip-tls-verify: true` — client-node rejects plain HTTP otherwise.
 * Import it in mLens, or add it through CDP:
 *
 *   window.mlens.clusters.addKubeconfigContent(`apiVersion: v1
 *   kind: Config
 *   clusters: [{name: fake, cluster: {server: "http://127.0.0.1:18443", insecure-skip-tls-verify: true}}]
 *   contexts: [{name: fake, context: {cluster: fake, user: fake, namespace: default}}]
 *   current-context: fake
 *   users: [{name: fake, user: {token: fake}}]`, "fake.yaml")
 *
 * Serves /version, discovery, namespaces, Pods and a single Pod. Watches are
 * intentionally not streamed: the UI exercises the list/table path, and the
 * watch badge may show an error (that is expected). Pod exec is supported for
 * the Files tab by running the command on the host, so the loopback-only server
 * refuses any upgrade that carries a browser Origin header.
 */
import http from "node:http";
import { spawn } from "node:child_process";
import { WebSocketServer } from "ws";

const portFlag = process.argv.indexOf("--port");
const port = Number(portFlag >= 0 ? process.argv[portFlag + 1] : process.env.PORT ?? 18443);
const slowFlag = process.argv.indexOf("--slow-discovery");
const slowDiscoveryMs = Number(slowFlag >= 0 ? process.argv[slowFlag + 1] : 0);
const now = new Date().toISOString();

const pod = (name, phase) => ({
  apiVersion: "v1",
  kind: "Pod",
  metadata: {
    name,
    namespace: "default",
    uid: `uid-${name}`,
    resourceVersion: "1",
    creationTimestamp: now,
    labels: { app: "web", tier: "frontend" },
    annotations: { "example.com/keep": "yes", "example.com/remove": "bye" },
    finalizers: ["example.com/hold"],
    managedFields: [
      { manager: "kubectl", operation: "Update", apiVersion: "v1", time: now, fieldsType: "FieldsV1", fieldsV1: {} },
    ],
    ownerReferences: [
      { apiVersion: "apps/v1", kind: "Deployment", name: "web", uid: "uid-web", controller: true },
    ],
  },
  spec: {
    containers: [
      {
        name: "app",
        image: "nginx:1.27",
        env: [
          {
            name: "A_VERY_LONG_ENVIRONMENT_VARIABLE_NAME_THAT_MUST_WRAP",
            value: "value",
          },
          {
            name: "SECRET_TOKEN",
            valueFrom: { secretKeyRef: { name: "web-secret", key: "token" } },
          },
        ],
        ports: [{ name: "http", containerPort: 8080, protocol: "TCP" }],
      },
      { name: "metrics", image: "nginx:1.27", ports: [{ name: "metrics", containerPort: 9090, protocol: "TCP" }] },
    ],
    nodeName: "fake-node",
  },
  status: {
    phase,
    containerStatuses: [
      {
        name: "app",
        ready: phase === "Running",
        restartCount: 0,
        image: "nginx:1.27",
        state: phase === "Running" ? { running: { startedAt: now } } : { waiting: { reason: "ContainerCreating" } },
      },
      {
        name: "metrics",
        ready: phase === "Running",
        restartCount: 0,
        image: "nginx:1.27",
        state: phase === "Running" ? { running: { startedAt: now } } : { waiting: { reason: "ContainerCreating" } },
      },
    ],
  },
});

// zap console output (controller-runtime style) with kubelet timestamps, so
// the log viewer can be exercised without a real cluster: level/logger tabs,
// a trailing JSON field object and a Go stack separated by blank lines.
const SAMPLE_LOG_LINES = [
  "INFO\tsetup\tstarting manager",
  "INFO\tcontroller-runtime.metrics\tStarting metrics server",
  'INFO\tstarting server\t{"name": "health probe", "addr": "[::]:8081"}',
  'DEBUG\tcontroller-runtime.cache\tUnexpected EOF during watch stream event decoding\t{"err": "unexpected EOF"}',
  'ERROR\tcontroller-runtime.cache.UnhandledError\tFailed to watch\t{"reflector": "pkg/mod/k8s.io/client-go@v0.34.0/tools/cache/reflector.go:290", "type": "*v1beta1.Machine", "error": "dial tcp [fd00::1]:443: connect: operation not permitted"}',
  "",
  "k8s.io/apimachinery/pkg/util/runtime.logError",
  "",
  "\t/go/pkg/mod/k8s.io/apimachinery@v0.34.0/pkg/util/runtime/runtime.go:221",
  "",
  "k8s.io/apimachinery/pkg/util/runtime.handleError",
  "",
  "\t/go/pkg/mod/k8s.io/apimachinery@v0.34.0/pkg/util/runtime/runtime.go:212",
  'INFO\thealth check ok\t{"request.path": "/healthz"}',
  'INFO\tadmission response denied\t{"Group": "controlplane.cluster.x-k8s.io", "Kind": "KubeadmControlPlane", "Namespace": "msk-mlz-dev-kore-net", "Allowed": false, "Error": "config spec changed"}',
];

function logStream() {
  const base = Date.parse(now);
  return SAMPLE_LOG_LINES.map((line, index) => {
    const timestamp = new Date(base + index * 1000).toISOString().replace(".000Z", "Z");
    return `${timestamp} ${line}`;
  }).join("\n") + "\n";
}

const vstask = (name, status) => ({
  apiVersion: "example.com/v1",
  kind: "VSTask",
  metadata: {
    name,
    namespace: "default",
    uid: `uid-${name}`,
    resourceVersion: "1",
    creationTimestamp: now,
  },
  spec: {},
  status,
});

const vstaskTags = ["v2,internet", "v1,dmz", "", "v2"];
const vstaskEnvironments = ["prod", "staging", "prod", "dev"];

const vstasks = [
  // The four generic tones: preparing/creating (amber), ready (green),
  // explicit error (red), and no recognisable status (grey).
  vstask("vst-preparing", {
    activeVSTask: "vst-d09f76df-277e-4596-b0e1-9e041fd67034",
    conditions: [
      {
        lastTransitionTime: "2026-11-23T13:49:43Z",
        message: "host preparing",
        reason: "Preparing",
        status: "False",
        type: "Available",
      },
    ],
  }),
  vstask("vst-ready", {
    conditions: [
      { lastTransitionTime: "2026-11-23T13:49:43Z", reason: "Ready", status: "True", type: "Available" },
    ],
  }),
  vstask("vst-error", {
    conditions: [
      {
        lastTransitionTime: "2026-11-23T13:49:43Z",
        message: "failed to provision host",
        reason: "Error",
        status: "False",
        type: "Available",
      },
    ],
  }),
  vstask("vst-unknown", { activeVSTask: "vst-unknown" }),
];

// Custom label/annotation column fixture: tags differ per object and one is
// empty, so "where is it / where is it not" is visible and sortable.
vstasks.forEach((task, index) => {
  task.metadata.labels = { environment: vstaskEnvironments[index] };
  const tags = vstaskTags[index];
  if (tags) task.metadata.annotations = { "minihub.mms.ru/tags": tags };
});

// Discovery is two-phase: this CRD makes `example.com` a CRD-served group, so
// the base phase shows only core/apps and the full phase adds VSTask. That is
// exactly the "standard kinds first, CRDs after" path.
const vstaskCrd = {
  apiVersion: "apiextensions.k8s.io/v1",
  kind: "CustomResourceDefinition",
  metadata: { name: "vstasks.example.com" },
  spec: {
    group: "example.com",
    names: { plural: "vstasks", singular: "vstask", kind: "VSTask", shortNames: ["vs"] },
    scope: "Namespaced",
    versions: [
      {
        name: "v1",
        served: true,
        storage: true,
        additionalPrinterColumns: [
          { name: "Status", type: "string", jsonPath: ".status.conditions[?(@.type=='Available')].reason" },
          { name: "Age", type: "date", jsonPath: ".metadata.creationTimestamp" },
        ],
      },
    ],
  },
};

const pods = [pod("web-1", "Running"), pod("web-2", "Pending")];

const deployments = [
  {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: "web",
      namespace: "default",
      uid: "uid-deployment-web",
      resourceVersion: "1",
      creationTimestamp: now,
      labels: { app: "web" },
    },
    spec: {
      replicas: 2,
      selector: { matchLabels: { app: "web" } },
      template: {
        metadata: { labels: { app: "web" } },
        spec: { containers: [{ name: "app", image: "nginx:1.27" }] },
      },
    },
    status: {
      replicas: 2,
      readyReplicas: 2,
      availableReplicas: 2,
      updatedReplicas: 2,
      observedGeneration: 1,
      conditions: [],
    },
  },
];

const nodes = [
  {
    apiVersion: "v1",
    kind: "Node",
    metadata: {
      name: "199r2288-mws-06",
      uid: "uid-node-1",
      resourceVersion: "1",
      creationTimestamp: now,
      labels: {
        "beta.kubernetes.io/arch": "amd64",
        "beta.kubernetes.io/os": "linux",
        "kubernetes.io/arch": "amd64",
        "kubernetes.io/hostname": "199r2288-mws-06",
        "kubernetes.io/os": "linux",
        "node-role.kubernetes.io/control-plane": "",
        "salt.mms.ru/deploy-group": "gamma",
      },
    },
    spec: { podCIDR: "10.244.0.0/24" },
    status: {
      conditions: [{ type: "Ready", status: "True", lastTransitionTime: now, reason: "KubeletReady" }],
      capacity: { cpu: "8", memory: "32Gi", pods: "110" },
      allocatable: { cpu: "8", memory: "32Gi", pods: "110" },
      nodeInfo: { kubeletVersion: "v1.30.0", osImage: "Ubuntu 24.04", containerRuntimeVersion: "containerd://1.7" },
    },
  },
];

const payload = {
  "/version": { major: "1", minor: "30", gitVersion: "v1.30.0" },
  "/api": { kind: "APIVersions", versions: ["v1"] },
  "/api/v1": {
    kind: "APIResourceList",
    groupVersion: "v1",
    resources: [
      { name: "pods", singularName: "pod", namespaced: true, kind: "Pod", verbs: ["get", "list", "watch"], shortNames: ["po"] },
      { name: "namespaces", singularName: "namespace", namespaced: false, kind: "Namespace", verbs: ["get", "list", "watch"], shortNames: ["ns"] },
      { name: "nodes", singularName: "node", namespaced: false, kind: "Node", verbs: ["get", "list", "watch"], shortNames: ["no"] },
      { name: "services", singularName: "service", namespaced: true, kind: "Service", verbs: ["get", "list", "watch"], shortNames: ["svc"] },
      { name: "events", singularName: "event", namespaced: true, kind: "Event", verbs: ["get", "list", "watch"], shortNames: ["ev"] },
      { name: "configmaps", singularName: "configmap", namespaced: true, kind: "ConfigMap", verbs: ["get", "list", "watch"], shortNames: ["cm"] },
      { name: "secrets", singularName: "secret", namespaced: true, kind: "Secret", verbs: ["get", "list", "watch"], shortNames: ["secret"] },
    ],
  },
  "/apis": {
    kind: "APIGroupList",
    groups: [
      {
        name: "apps",
        versions: [{ groupVersion: "apps/v1", version: "v1" }],
        preferredVersion: { groupVersion: "apps/v1", version: "v1" },
      },
      {
        name: "example.com",
        versions: [{ groupVersion: "example.com/v1", version: "v1" }],
        preferredVersion: { groupVersion: "example.com/v1", version: "v1" },
      },
    ],
  },
  "/apis/apps/v1": {
    kind: "APIResourceList",
    groupVersion: "apps/v1",
    resources: [
      {
        name: "deployments",
        singularName: "deployment",
        namespaced: true,
        kind: "Deployment",
        verbs: ["get", "list", "watch"],
        shortNames: ["deploy"],
      },
    ],
  },
  "/apis/apps/v1/namespaces/default/deployments": {
    kind: "DeploymentList",
    metadata: { resourceVersion: "1" },
    items: deployments,
  },
  "/apis/apps/v1/deployments": {
    kind: "DeploymentList",
    metadata: { resourceVersion: "1" },
    items: deployments,
  },
  "/apis/apps/v1/namespaces/default/deployments/web": deployments[0],
  "/apis/example.com/v1": {
    kind: "APIResourceList",
    groupVersion: "example.com/v1",
    resources: [
      {
        name: "vstasks",
        singularName: "vstask",
        namespaced: true,
        kind: "VSTask",
        verbs: ["get", "list", "watch"],
      },
    ],
  },
  "/apis/example.com/v1/vstasks": {
    kind: "VSTaskList",
    metadata: { resourceVersion: "1" },
    items: vstasks,
  },
  "/apis/example.com/v1/namespaces/default/vstasks": {
    kind: "VSTaskList",
    metadata: { resourceVersion: "1" },
    items: vstasks,
  },
  "/apis/apiextensions.k8s.io/v1/customresourcedefinitions": {
    kind: "CustomResourceDefinitionList",
    items: [vstaskCrd],
  },
  "/api/v1/namespaces": {
    kind: "NamespaceList",
    metadata: { resourceVersion: "1" },
    items: [{ metadata: { name: "default", uid: "ns1", resourceVersion: "1" }, status: { phase: "Active" } }],
  },
  "/api/v1/namespaces/default": {
    kind: "Namespace",
    metadata: {
      name: "default",
      uid: "ns1",
      resourceVersion: "1",
      labels: { "kubernetes.io/metadata.name": "default", team: "platform" },
    },
    status: { phase: "Active" },
  },
  "/api/v1/nodes": { kind: "NodeList", metadata: { resourceVersion: "1" }, items: nodes },
  "/api/v1/pods": {
    kind: "PodList",
    metadata: { resourceVersion: "1" },
    items: pods,
  },
  "/api/v1/namespaces/default/pods": {
    kind: "PodList",
    metadata: { resourceVersion: "1" },
    items: pods,
  },
  "/api/v1/namespaces/default/pods/web-1": pods[0],
  "/api/v1/namespaces/default/pods/web-2": pods[1],
  "/apis/example.com/v1/namespaces/default/vstasks/vst-preparing": vstasks[0],
  "/apis/example.com/v1/namespaces/default/vstasks/vst-ready": vstasks[1],
  "/apis/example.com/v1/namespaces/default/vstasks/vst-error": vstasks[2],
  "/apis/example.com/v1/namespaces/default/vstasks/vst-unknown": vstasks[3],
  "/api/v1/services": { kind: "ServiceList", metadata: { resourceVersion: "1" }, items: [] },
  "/api/v1/events": { kind: "EventList", metadata: { resourceVersion: "1" }, items: [] },
  "/api/v1/configmaps": { kind: "ConfigMapList", metadata: { resourceVersion: "1" }, items: [] },
  "/api/v1/namespaces/default/secrets/web-secret": {
    apiVersion: "v1",
    kind: "Secret",
    metadata: { name: "web-secret", namespace: "default", uid: "secret-web", resourceVersion: "1" },
    type: "Opaque",
    data: { token: Buffer.from("s3cr3t").toString("base64") },
  },
};

function mergePatch(target, patch) {
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete target[key];
      continue;
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      if (!target[key] || typeof target[key] !== "object") target[key] = {};
      mergePatch(target[key], value);
      continue;
    }
    target[key] = value;
  }
  return target;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  const logMatch = /^\/api\/v1\/namespaces\/[^/]+\/pods\/[^/]+\/log$/.exec(url.pathname);
  if (logMatch) {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(logStream());
    return;
  }
  if (req.method === "POST" && url.pathname === "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews") {
    // The resource browser asks whether Delete/Patch/Create are allowed; the
    // fake cluster has no RBAC, so grant everything to keep Create actionable.
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          apiVersion: "authorization.k8s.io/v1",
          kind: "SelfSubjectAccessReview",
          status: { allowed: true },
        }),
      );
    });
    return;
  }
  if (req.method === "PATCH") {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const target = payload[url.pathname];
      let patch = {};
      try {
        patch = JSON.parse(raw);
      } catch {
        // keep empty patch
      }
      if (target && typeof target === "object" && !("items" in target)) {
        mergePatch(target, patch);
        if (target.metadata) {
          target.metadata.resourceVersion = String(Number(target.metadata.resourceVersion ?? 1) + 1);
        }
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(target ?? patch));
    });
    return;
  }
  const body = payload[url.pathname] ?? { kind: "List", metadata: { resourceVersion: "1" }, items: [] };
  const discoveryPath =
    url.pathname === "/api/v1" ||
    url.pathname === "/apis" ||
    url.pathname === "/apis/apiextensions.k8s.io/v1/customresourcedefinitions";
  const respond = () => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (slowDiscoveryMs > 0 && discoveryPath) setTimeout(respond, slowDiscoveryMs);
  else respond();
});

/**
 * Exec over WebSocket (`v4.channel.k8s.io` framing) for the Pod file browser.
 * The fake pod runs the command on the host, so only the loopback-only test
 * server should ever see this. stdin/status frames follow the real protocol.
 */
const execServer = new WebSocketServer({ noServer: true });

function execFrame(ws, channel, data) {
  if (ws.readyState !== 1) return;
  const payload = Buffer.allocUnsafe(data.length + 1);
  payload[0] = channel;
  data.copy(payload, 1);
  ws.send(payload);
}

function execStatus(ws, exitCode, message) {
  const status =
    exitCode === 0
      ? { metadata: {}, status: "Success" }
      : {
          metadata: {},
          status: "Failure",
          reason: exitCode === null ? "ExecFailed" : "NonZeroExitCode",
          message: message ?? `command terminated with exit code ${exitCode}`,
          ...(exitCode === null
            ? {}
            : { details: { causes: [{ reason: "ExitCode", message: String(exitCode) }] } }),
        };
  const payload = Buffer.from(JSON.stringify(status));
  if (ws.readyState !== 1) return;
  const frame = Buffer.allocUnsafe(payload.length + 1);
  frame[0] = 3;
  payload.copy(frame, 1);
  ws.send(frame, () => {
    try {
      ws.close();
    } catch {
      // already closed
    }
  });
}

function handleExec(ws, url) {
  const command = url.searchParams.getAll("command");
  if (command.length === 0) {
    execStatus(ws, null, "exec: no command was provided");
    return;
  }
  let settled = false;
  const child = spawn(command[0], command.slice(1), {
    env: { ...process.env, LC_ALL: "C", LANG: "C" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => execFrame(ws, 1, chunk));
  child.stderr.on("data", (chunk) => execFrame(ws, 2, chunk));
  child.on("error", (error) => {
    if (settled) return;
    settled = true;
    execStatus(ws, null, `exec: "${command[0]}": ${error.message}`);
  });
  child.on("close", (code, signal) => {
    if (settled) return;
    settled = true;
    execStatus(ws, code ?? (signal ? 1 : 0));
  });
  ws.on("message", (data) => {
    const frame = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (frame.length === 0) return;
    if (frame[0] === 0 && child.stdin.writable) child.stdin.write(frame.subarray(1));
    if (frame[0] === 255 && child.stdin.writable) child.stdin.end();
  });
  ws.on("close", () => {
    if (!settled) child.kill("SIGTERM");
  });
}

server.on("upgrade", (request, socket, head) => {
  // A browser always sends Origin; refusing it keeps a random page from using
  // the fake pod exec endpoint to run commands on this machine.
  if (request.headers.origin) {
    socket.destroy();
    return;
  }
  const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
  if (!/^\/api\/v1\/namespaces\/[^/]+\/pods\/[^/]+\/exec$/.test(url.pathname)) {
    socket.destroy();
    return;
  }
  execServer.handleUpgrade(request, socket, head, (ws) => handleExec(ws, url));
});

server.listen(port, "127.0.0.1", () => {
  console.log(`fake Kubernetes API on http://127.0.0.1:${port}`);
});
