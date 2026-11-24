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
 * watch badge may show an error (that is expected).
 */
import http from "node:http";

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
  },
  spec: { containers: [{ name: "app", image: "nginx:1.27" }], nodeName: "fake-node" },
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
    ],
  },
});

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

const pods = [pod("web-1", "Running"), pod("web-2", "Pending")];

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
    ],
  },
  "/apis": {
    kind: "APIGroupList",
    groups: [
      {
        name: "example.com",
        versions: [{ groupVersion: "example.com/v1", version: "v1" }],
        preferredVersion: { groupVersion: "example.com/v1", version: "v1" },
      },
    ],
  },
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
  "/apis/apiextensions.k8s.io/v1/customresourcedefinitions": { kind: "CustomResourceDefinitionList", items: [] },
  "/api/v1/namespaces": {
    kind: "NamespaceList",
    metadata: { resourceVersion: "1" },
    items: [{ metadata: { name: "default", uid: "ns1", resourceVersion: "1" }, status: { phase: "Active" } }],
  },
  "/api/v1/namespaces/default": {
    kind: "Namespace",
    metadata: { name: "default", uid: "ns1", resourceVersion: "1" },
    status: { phase: "Active" },
  },
  "/api/v1/nodes": { kind: "NodeList", metadata: { resourceVersion: "1" }, items: [] },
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

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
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
  })
  .listen(port, "127.0.0.1", () => {
    console.log(`fake Kubernetes API on http://127.0.0.1:${port}`);
  });
