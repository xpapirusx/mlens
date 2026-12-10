import { expect, test } from "@playwright/test";
import net from "node:net";
import { launchApp, mlens, mlensRejects, waitFor, type AppHandle } from "./fixtures";
import {
  apply,
  count,
  createTempKubeconfig,
  kubectl,
  kubectlJSON,
  remove,
  testContextName,
  testKubeconfigPath,
} from "../harness/kube.mjs";

const KUBE = testKubeconfigPath();
const CONTEXT = KUBE ? testContextName(KUBE) : "";
const NS = "mlens-p0";

test.describe.configure({ mode: "serial" });
test.skip(!KUBE, "Set MLENS_TEST_KUBECONFIG (or run make cluster-up) for the cluster suite");

let app: AppHandle;
let clusterId: string;

function freshWebPod() {
  const pods = kubectlJSON(KUBE, ["get", "pods", "-n", NS, "-l", "app=p0-web"]).items;
  return (
    pods.find(
      (pod: any) =>
        !pod.metadata?.deletionTimestamp &&
        (pod.status?.containerStatuses ?? []).every((status: any) => status.ready),
    )?.metadata?.name ?? ""
  );
}

async function readyWebPod() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const name = freshWebPod();
    if (name) return name;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("No Ready p0-web pod");
}

/** Open a cluster row from the catalog (the catalog opens on Welcome). */
async function openClusterFromCatalog(page: AppHandle["page"]) {
  const browse = page.getByRole("button", { name: "Browse Clusters in Catalog" });
  if (await browse.isVisible().catch(() => false)) await browse.click();
  await page.getByText("mlens-p0", { exact: false }).first().click();
}

/** Open a kind in the resource sidebar without depending on group state. */
async function openSidebarKind(page: AppHandle["page"], groupName: RegExp, kindName: string) {
  const sidebar = page.locator("aside").last();
  const group = sidebar.getByRole("button", { name: groupName }).first();
  await group.waitFor({ timeout: 15000 });
  const kind = sidebar.getByRole("button", { name: kindName, exact: true });
  if (!(await kind.isVisible().catch(() => false))) await group.click();
  await kind.click();
}

async function setupEvents() {
  await app.page.evaluate(() => {
    const w = window as any;
    w.__e2e = { watch: [], logs: [], logEnds: [], execData: [], execExits: [], termData: [], termExits: [] };
    w.mlens.resources.onWatchEvent((batch: any) => w.__e2e.watch.push(...batch.events));
    w.mlens.logs.onChunk((payload: any) => w.__e2e.logs.push(payload));
    w.mlens.logs.onEnd((payload: any) => w.__e2e.logEnds.push(payload));
    w.mlens.exec.onData((payload: any) => w.__e2e.execData.push(payload));
    w.mlens.exec.onExit((payload: any) => w.__e2e.execExits.push(payload));
    w.mlens.terminal.onData((payload: any) => w.__e2e.termData.push(payload));
    w.mlens.terminal.onExit((payload: any) => w.__e2e.termExits.push(payload));
  });
}

test.beforeAll(async () => {
  if (!KUBE) return;
  app = await launchApp({ kubeconfigPath: KUBE });
  const listing = await mlens<any>(app.page, ["clusters", "listKubeconfigs"]);
  const cluster = listing.clusters.find((entry: any) => entry.context === CONTEXT);
  expect(cluster, `cluster ${CONTEXT} is in the catalog`).toBeTruthy();
  clusterId = cluster.id;
  await setupEvents();
  await mlens(app.page, ["clusters", "connect"], clusterId);
});

test.afterAll(async () => {
  if (clusterId) await mlens(app.page, ["clusters", "disconnect"], clusterId).catch(() => undefined);
  await app?.close();
});

test("CON-01: connect, health, idempotent reconnect and disconnect", async () => {
  const info = await mlens<any>(app.page, ["clusters", "connect"], clusterId);
  expect(info.context).toBe(CONTEXT);
  expect(info.namespaces).toContain(NS);

  const health = await mlens<any>(app.page, ["clusters", "health"], clusterId);
  expect(health.status).toBe("connected");

  const again = await mlens<any>(app.page, ["clusters", "connect"], clusterId);
  expect(again.connectedAt).toBe(info.connectedAt);

  await mlens(app.page, ["clusters", "disconnect"], clusterId);
  expect((await mlens<any>(app.page, ["clusters", "health"], clusterId)).status).toBe("disconnected");
  await mlens(app.page, ["clusters", "connect"], clusterId);
});

test("CON-02: unreachable, bad auth and cancellation are readable and recoverable", async () => {
  const unreachable = createTempKubeconfig(KUBE, (config: any) => {
    config.clusters[0].cluster.server = "https://127.0.0.1:1";
  });
  const unreachableSource = await mlens<any>(app.page, ["clusters", "addKubeconfigPath"], unreachable);
  const unreachableCluster = (
    await mlens<any>(app.page, ["clusters", "listKubeconfigs"])
  ).clusters.find((entry: any) => entry.kubeconfigPath === unreachableSource.path);
  const unreachableError = await mlensRejects(app.page, ["clusters", "connect"], unreachableCluster.id);
  expect(unreachableError).toMatch(/Cannot reach|ECONNREFUSED|refused/i);

  const badAuth = createTempKubeconfig(KUBE, (config: any) => {
    config.users[0].user = { token: "p0-wrong-token" };
    config.clusters[0].cluster["insecure-skip-tls-verify"] = true;
  });
  const badSource = await mlens<any>(app.page, ["clusters", "addKubeconfigPath"], badAuth);
  const badCluster = (
    await mlens<any>(app.page, ["clusters", "listKubeconfigs"])
  ).clusters.find((entry: any) => entry.kubeconfigPath === badSource.path);
  const authError = await mlensRejects(app.page, ["clusters", "connect"], badCluster.id);
  expect(authError).toMatch(/Authentication failed|Unauthorized|401/i);

  const timeoutConfig = createTempKubeconfig(KUBE, (config: any) => {
    config.clusters[0].cluster.server = "https://10.255.255.1:6443";
  });
  const timeoutSource = await mlens<any>(app.page, ["clusters", "addKubeconfigPath"], timeoutConfig);
  const timeoutCluster = (
    await mlens<any>(app.page, ["clusters", "listKubeconfigs"])
  ).clusters.find((entry: any) => entry.kubeconfigPath === timeoutSource.path);
  await app.page.evaluate((id) => {
    (window as any).__cancel = (window as any).mlens.clusters
      .connect(id)
      .then(() => "RESOLVED")
      .catch((error: any) => String(error));
  }, timeoutCluster.id);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await mlens(app.page, ["clusters", "disconnect"], timeoutCluster.id);
  const cancelled = await app.page.evaluate(() => (window as any).__cancel);
  expect(cancelled).toMatch(/cancel|Cannot reach|timed out/i);
});

test("DISC-01: core, apps and CRD printer columns are discovered", async () => {
  const discovered = await mlens<any>(app.page, ["resources", "discover"], clusterId);
  const resources: any[] = Array.isArray(discovered) ? discovered : discovered.resources;
  const pod = resources.find((entry: any) => entry.apiVersion === "v1" && entry.kind === "Pod");
  const deployment = resources.find((entry: any) => entry.apiVersion === "apps/v1" && entry.kind === "Deployment");
  const vstask = resources.find((entry: any) => entry.apiVersion === "example.com/v1" && entry.kind === "VSTask");
  expect(pod).toBeTruthy();
  expect(deployment).toBeTruthy();
  expect(vstask).toBeTruthy();
  expect(vstask.printerColumns.some((column: any) => column.name === "Phase")).toBe(true);
});

test("LST-01/LST-03: pagination, namespace scope, selectors and live watch", async () => {
  const first = await mlens<any>(app.page, ["resources", "list"], {
    clusterId,
    apiVersion: "v1",
    kind: "Pod",
    namespace: NS,
    limit: 2,
  });
  expect(first.items.length).toBeGreaterThan(0);
  if (first.continueToken) {
    const second = await mlens<any>(app.page, ["resources", "list"], {
      clusterId,
      apiVersion: "v1",
      kind: "Pod",
      namespace: NS,
      limit: 2,
      continueToken: first.continueToken,
    });
    const firstUids = new Set(first.items.map((item: any) => item.metadata?.uid));
    expect(second.items.every((item: any) => !firstUids.has(item.metadata?.uid))).toBe(true);
  }

  const one = await mlens<any>(app.page, ["resources", "list"], {
    clusterId,
    apiVersion: "v1",
    kind: "ConfigMap",
    namespace: NS,
  });
  const other = await mlens<any>(app.page, ["resources", "list"], {
    clusterId,
    apiVersion: "v1",
    kind: "ConfigMap",
    namespace: "mlens-p0-b",
  });
  expect(one.items.some((item: any) => item.metadata?.name === "p0-config")).toBe(true);
  expect(other.items.some((item: any) => item.metadata?.name === "other-config")).toBe(true);

  const byLabel = await mlens<any>(app.page, ["resources", "list"], {
    clusterId,
    apiVersion: "v1",
    kind: "Pod",
    namespace: NS,
    labelSelector: "app=p0-shell",
  });
  expect(byLabel.items.map((item: any) => item.metadata.name)).toEqual(["p0-shell"]);

  const name = `p0-watch-${Date.now()}`;
  await mlens(app.page, ["resources", "watch"], {
    subscriptionId: "p0-watch",
    clusterId,
    apiVersion: "v1",
    kind: "ConfigMap",
    namespace: NS,
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
  apply(KUBE, `apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: ${name}\n  namespace: ${NS}\ndata:\n  x: "y"\n`);
  await waitFor(
    app.page,
    () =>
      app.page.evaluate(
        (target) => (window as any).__e2e.watch.some((event: any) => event.type === "ADDED" && event.object?.metadata?.name === target),
        name,
      ),
    "ADDED watch event",
  );
  remove(KUBE, "configmap", name, NS);
  await waitFor(
    app.page,
    () =>
      app.page.evaluate(
        (target) => (window as any).__e2e.watch.some((event: any) => event.type === "DELETED" && event.object?.metadata?.name === target),
        name,
      ),
    "DELETED watch event",
  );
  await mlens(app.page, ["resources", "unwatch"], "p0-watch");
});

test("LST-02: counts match the API", async () => {
  const result = await mlens<any>(app.page, ["resources", "counts"], {
    clusterId,
    resources: [{ apiVersion: "v1", kind: "ConfigMap", namespace: NS }],
  });
  expect(result[0].count).toBe(count(KUBE, "configmaps", NS));
  expect(result[0].error).toBeUndefined();
});

test("MUT-01: scale, restart, pause/resume, suspend and force delete reach the API", async () => {
  const target = { clusterId, apiVersion: "apps/v1", kind: "Deployment", namespace: NS, name: "p0-web" };
  await mlens(app.page, ["resources", "scale"], { ...target, replicas: 3 });
  expect(kubectlJSON(KUBE, ["get", "deployment", "p0-web", "-n", NS]).spec.replicas).toBe(3);

  const before = kubectlJSON(KUBE, ["get", "deployment", "p0-web", "-n", NS]).spec.template.metadata.annotations?.[
    "kubectl.kubernetes.io/restartedAt"
  ];
  await mlens(app.page, ["resources", "restart"], target);
  const after = kubectlJSON(KUBE, ["get", "deployment", "p0-web", "-n", NS]).spec.template.metadata.annotations?.[
    "kubectl.kubernetes.io/restartedAt"
  ];
  expect(after).not.toBe(before);

  await mlens(app.page, ["resources", "patch"], { ...target, patch: { spec: { paused: true } } });
  expect(kubectlJSON(KUBE, ["get", "deployment", "p0-web", "-n", NS]).spec.paused).toBe(true);
  await mlens(app.page, ["resources", "patch"], { ...target, patch: { spec: { paused: false } } });

  const cron = { clusterId, apiVersion: "batch/v1", kind: "CronJob", namespace: NS, name: "p0-cron" };
  await mlens(app.page, ["resources", "patch"], { ...cron, patch: { spec: { suspend: true } } });
  expect(kubectlJSON(KUBE, ["get", "cronjob", "p0-cron", "-n", NS]).spec.suspend).toBe(true);
  await mlens(app.page, ["resources", "patch"], { ...cron, patch: { spec: { suspend: false } } });

  const cm = `p0-force-${Date.now()}`;
  apply(KUBE, `apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: ${cm}\n  namespace: ${NS}\ndata:\n  x: "y"\n`);
  await mlens(app.page, ["resources", "delete"], {
    clusterId,
    apiVersion: "v1",
    kind: "ConfigMap",
    namespace: NS,
    name: cm,
    deleteMode: "force_delete",
  });
  expect(kubectlJSON(KUBE, ["get", "configmaps", "-n", NS]).items.some((item: any) => item.metadata.name === cm)).toBe(false);
  await mlens(app.page, ["resources", "scale"], { ...target, replicas: 2 });
});

test("MUT-02: dry-run does not write and multi-doc apply creates every object", async () => {
  const invalid = `apiVersion: v1
kind: ConfigMap
metadata:
  name: p0-dryrun-invalid
  namespace: ${NS}
data:
  x: "y"
---
this is not yaml: [
`;
  const dryError = await mlensRejects(app.page, ["resources", "apply"], { clusterId, yaml: invalid, dryRun: true });
  expect(dryError).toMatch(/Invalid YAML|YAML|parse/i);

  const suffix = Date.now();
  const first = `p0-multi-a-${suffix}`;
  const second = `p0-multi-b-${suffix}`;
  const yaml = `apiVersion: v1
kind: ConfigMap
metadata:
  name: ${first}
  namespace: ${NS}
data:
  x: "1"
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: ${second}
  namespace: ${NS}
data:
  x: "2"
`;
  const results = await mlens<any>(app.page, ["resources", "apply"], { clusterId, yaml, dryRun: false });
  expect(results).toHaveLength(2);
  expect(kubectlJSON(KUBE, ["get", "configmap", first, "-n", NS]).data.x).toBe("1");
  expect(kubectlJSON(KUBE, ["get", "configmap", second, "-n", NS]).data.x).toBe("2");
  remove(KUBE, "configmap", first, NS);
  remove(KUBE, "configmap", second, NS);
});

test("MUT-04: YAML apply removes finalizers and force finalize clears a stuck CR", async () => {
  const suffix = Date.now();
  const crYaml = (name: string, finalizer: boolean) => `apiVersion: example.com/v1
kind: VSTask
metadata:
  name: ${name}
  namespace: ${NS}
${finalizer ? "  finalizers:\n    - example.com/hold\n" : ""}spec:
  target: p0
`;

  // The YAML tab's Apply replaces the object; deleting the finalizer from the
  // document must actually remove it (server-owned metadata is the only thing
  // inherited from the live object).
  const edited = `p0-finalizer-edit-${suffix}`;
  apply(KUBE, crYaml(edited, true));
  expect(kubectlJSON(KUBE, ["get", "vstasks.example.com", edited, "-n", NS]).metadata.finalizers).toEqual([
    "example.com/hold",
  ]);
  await mlens(app.page, ["resources", "apply"], { clusterId, yaml: crYaml(edited, false), dryRun: false });
  expect(kubectlJSON(KUBE, ["get", "vstasks.example.com", edited, "-n", NS]).metadata.finalizers ?? []).toEqual([]);
  await mlens(app.page, ["resources", "delete"], {
    clusterId,
    apiVersion: "example.com/v1",
    kind: "VSTask",
    namespace: NS,
    name: edited,
  });
  await waitFor(
    app.page,
    () =>
      kubectl(KUBE, ["get", "vstasks.example.com", edited, "-n", NS, "--ignore-not-found", "-o", "name"]).trim() === "",
    "edited CR deletion",
  );

  // A normal DELETE cannot finish a CR whose finalizer never releases. Force
  // delete clears the finalizer first, so the object actually disappears.
  const stuck = `p0-finalizer-stuck-${suffix}`;
  apply(KUBE, crYaml(stuck, true));
  await mlens(app.page, ["resources", "delete"], {
    clusterId,
    apiVersion: "example.com/v1",
    kind: "VSTask",
    namespace: NS,
    name: stuck,
  });
  const terminating = kubectlJSON(KUBE, ["get", "vstasks.example.com", stuck, "-n", NS]);
  expect(terminating.metadata.deletionTimestamp).toBeTruthy();

  await mlens(app.page, ["resources", "delete"], {
    clusterId,
    apiVersion: "example.com/v1",
    kind: "VSTask",
    namespace: NS,
    name: stuck,
    deleteMode: "force_finalize",
  });
  await waitFor(
    app.page,
    () =>
      kubectl(KUBE, ["get", "vstasks.example.com", stuck, "-n", NS, "--ignore-not-found", "-o", "name"]).trim() === "",
    "force-finalized stuck CR",
  );
});

test("MUT-05: YAML apply updates labels, annotations and spec on a built-in and a CR", async () => {
  const suffix = Date.now();
  const cm = `p0-meta-cm-${suffix}`;
  const cmYaml = (value: string) => `apiVersion: v1
kind: ConfigMap
metadata:
  name: ${cm}
  namespace: ${NS}
  labels:
    app: ${value}
  annotations:
    note: ${value}
data:
  value: "${value}"
`;
  apply(KUBE, cmYaml("before"));
  await mlens(app.page, ["resources", "apply"], { clusterId, yaml: cmYaml("after"), dryRun: false });
  const cmObject = kubectlJSON(KUBE, ["get", "configmap", cm, "-n", NS]);
  expect(cmObject.metadata.labels.app).toBe("after");
  expect(cmObject.metadata.annotations.note).toBe("after");
  expect(cmObject.data.value).toBe("after");
  remove(KUBE, "configmap", cm, NS);

  const cr = `p0-meta-cr-${suffix}`;
  const crYaml = (value: string) => `apiVersion: example.com/v1
kind: VSTask
metadata:
  name: ${cr}
  namespace: ${NS}
  labels:
    app: ${value}
  annotations:
    note: ${value}
spec:
  target: ${value}
`;
  apply(KUBE, crYaml("before"));
  await mlens(app.page, ["resources", "apply"], { clusterId, yaml: crYaml("after"), dryRun: false });
  const crObject = kubectlJSON(KUBE, ["get", "vstasks.example.com", cr, "-n", NS]);
  expect(crObject.metadata.labels.app).toBe("after");
  expect(crObject.metadata.annotations.note).toBe("after");
  expect(crObject.spec.target).toBe("after");
  remove(KUBE, "vstask", cr, NS);
});

test("UI-CRUD-01: Create from YAML, scale and delete through the UI", async () => {
  const name = `p0-ui-crud-${Date.now()}`;
  const yaml = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}
  namespace: ${NS}
spec:
  replicas: 1
  selector:
    matchLabels:
      app: ${name}
  template:
    metadata:
      labels:
        app: ${name}
    spec:
      containers:
        - name: app
          image: nginx:1.27-alpine
`;
  const exists = () => {
    try {
      return kubectlJSON(KUBE, ["get", "deployment", name, "-n", NS]).metadata.name === name;
    } catch {
      return false;
    }
  };
  const replicas = () => {
    try {
      return Number(kubectlJSON(KUBE, ["get", "deployment", name, "-n", NS]).spec.replicas);
    } catch {
      return -1;
    }
  };

  try {
    // Open the already-connected cluster and the Deployments table.
    await openClusterFromCatalog(app.page);
    await openSidebarKind(app.page, /workloads/i, "Deployments");
    await app.page.locator("[data-resource-row]").first().waitFor();

    // Create: the Create button opens the YAML dock; type into Monaco and Apply.
    await app.page.getByRole("button", { name: "Create", exact: true }).click();
    const dock = app.page.locator("[data-terminal-dock]");
    await dock.getByRole("tab", { name: "Create from YAML" }).waitFor();
    await dock.locator(".monaco-editor").first().click();
    await app.page.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A");
    // Paste instead of insertText: Monaco's auto-indent strips leading spaces
    // from multi-line insertText input, which corrupts the YAML.
    await app.app.evaluate(({ clipboard }, text) => clipboard.writeText(text), yaml);
    await app.page.keyboard.press(process.platform === "darwin" ? "Meta+V" : "Control+V");
    await dock.getByRole("button", { name: "Apply", exact: true }).click();
    await waitFor(app.page, () => exists(), "created deployment");

    // Update: open the row and use the Scale action in the details header.
    const row = app.page.locator("[data-resource-row]").filter({ hasText: name }).first();
    await row.waitFor();
    await row.click();
    const setImage = app.page.getByRole("button", { name: "Set image", exact: true });
    await setImage.scrollIntoViewIfNeeded();
    await expect(setImage).toBeVisible();
    expect(await setImage.locator("xpath=..").evaluate((element) => getComputedStyle(element).overflowX)).toBe("auto");
    await app.page.getByRole("button", { name: "Scale", exact: true }).first().click();
    const dialog = app.page.getByRole("dialog");
    await dialog.locator("#scale-replicas").fill("2");
    await dialog.getByRole("button", { name: "Scale", exact: true }).click();
    await waitFor(
      app.page,
      () => replicas() === 2,
      "scaled deployment",
    );

    // Delete: close the details so the actions column is fully visible, then
    // row ⋮ menu → Delete… → confirm.
    await app.page.getByTitle("Close tab", { exact: true }).first().click();
    await row.locator("[data-row-menu]").click();
    await app.page.getByRole("menuitem", { name: /^Delete…$/ }).click();
    const confirm = app.page.getByRole("dialog");
    await confirm.getByRole("button", { name: "Delete resource", exact: true }).click();
    await waitFor(app.page, () => !exists(), "deleted deployment");
  } finally {
    try {
      remove(KUBE, "deployment", name, NS);
    } catch {
      // The UI already deleted it, or the cluster is gone.
    }
  }
});

test("UI-YAML-01: YAML editor cursor alignment and edit location", async () => {
  await openClusterFromCatalog(app.page);
  await openSidebarKind(app.page, /workloads/i, "Pods");
  await app.page.locator("[data-resource-row]").first().waitFor();
  await app.page.getByRole("button", { name: "Create", exact: true }).click();
  const dock = app.page.locator("[data-terminal-dock]");
  await dock.getByRole("tab", { name: "Create from YAML" }).waitFor();
  await dock.locator(".monaco-editor").first().click();
  await app.page.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A");

  const yaml = `apiVersion: v1
kind: ConfigMap
metadata:
  name: p0-yaml-editor
  namespace: ${NS}
data:
  first: one
  second: two
`;
  await app.app.evaluate(({ clipboard }, text) => clipboard.writeText(text), yaml);
  await app.page.keyboard.press(process.platform === "darwin" ? "Meta+V" : "Control+V");
  await app.page.waitForTimeout(150);

  const lineInfo = await app.page.evaluate(() => {
    const editor = document.querySelector("[data-terminal-dock] .monaco-editor");
    const line = [...(editor?.querySelectorAll(".view-line") ?? [])][6];
    if (!editor || !line) return null;
    const rect = line.getBoundingClientRect();
    return { x: rect.left + 80, y: rect.top + rect.height / 2 };
  });
  expect(lineInfo).not.toBeNull();
  await app.page.mouse.click(lineInfo!.x, lineInfo!.y);
  await app.page.keyboard.press("End");
  await app.page.keyboard.type(" #cursor-check");
  await app.page.waitForTimeout(150);

  const aligned = await app.page.evaluate(() => {
    const editor = document.querySelector("[data-terminal-dock] .monaco-editor");
    const cursor = editor?.querySelector(".cursors-layer .cursor");
    const current = editor?.querySelector(".current-line");
    const line = [...(editor?.querySelectorAll(".view-line") ?? [])][6];
    return {
      cursor: cursor?.getBoundingClientRect().top,
      current: current?.getBoundingClientRect().top,
      line: line?.getBoundingClientRect().top,
      text: line?.textContent ?? "",
    };
  });
  // The cursor and the current-line highlight must sit on the line that was
  // clicked; lineHeight: 0 used to drift from the rendered text.
  expect(Math.abs((aligned.cursor ?? 0) - (aligned.line ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((aligned.current ?? 0) - (aligned.line ?? 0))).toBeLessThanOrEqual(1);
  expect(aligned.text).toContain("#cursor-check");
});

test("LOG-01/LOG-02: live logs, timestamps, previous container, stop/restart", async () => {
  const streamId = `p0-log-${Date.now()}`;
  await mlens(app.page, ["logs", "start"], {
    streamId,
    clusterId,
    namespace: NS,
    pod: "p0-shell",
    container: "shell",
    follow: true,
    tailLines: 5,
    timestamps: true,
  });
  await waitFor(
    app.page,
    () =>
      app.page.evaluate(
        (id) => (window as any).__e2e.logs.some((entry: any) => entry.streamId === id && entry.chunk.includes("p0 log line")),
        streamId,
      ),
    "live log lines",
  );
  const chunk = await app.page.evaluate(
    (id) =>
      (window as any).__e2e.logs.find((entry: any) => entry.streamId === id && entry.chunk.includes("p0 log line"))?.chunk ?? "",
    streamId,
  );
  expect(chunk).toMatch(/\d{4}-\d{2}-\d{2}T/);
  await mlens(app.page, ["logs", "stop"], streamId);

  const previousId = `p0-prev-${Date.now()}`;
  await mlens(app.page, ["logs", "start"], {
    streamId: previousId,
    clusterId,
    namespace: NS,
    pod: "p0-crash",
    container: "crash",
    previous: true,
    follow: false,
    tailLines: 5,
    timestamps: true,
  });
  await waitFor(
    app.page,
    () =>
      app.page.evaluate(
        (id) =>
          (window as any).__e2e.logs.some(
            (entry: any) => entry.streamId === id && entry.chunk.includes("previous-run-line"),
          ),
        previousId,
      ),
    "previous container logs",
    30_000,
  );
});

test("EXEC-01/EXEC-02: argv, exit code and missing command", async () => {
  const sessionId = `p0-exec-${Date.now()}`;
  await mlens(app.page, ["exec", "start"], {
    sessionId,
    clusterId,
    namespace: NS,
    pod: "p0-shell",
    container: "shell",
    command: ["sh", "-c", "echo P0_EXEC_OK; exit 3"],
    tty: true,
    cols: 80,
    rows: 24,
  });
  await waitFor(
    app.page,
    () => app.page.evaluate((id) => (window as any).__e2e.execExits.some((entry: any) => entry.sessionId === id), sessionId),
    "exec exit frame",
  );
  const data = await app.page.evaluate(
    (id) =>
      (window as any).__e2e.execData
        .filter((entry: any) => entry.sessionId === id)
        .map((entry: any) => entry.data)
        .join(""),
    sessionId,
  );
  const exit = await app.page.evaluate(
    (id) => (window as any).__e2e.execExits.find((entry: any) => entry.sessionId === id),
    sessionId,
  );
  expect(data).toContain("P0_EXEC_OK");
  expect(exit.exitCode).toBe(3);
  expect(exit.error).toBeUndefined();

  const missingId = `p0-exec-missing-${Date.now()}`;
  await mlens(app.page, ["exec", "start"], {
    sessionId: missingId,
    clusterId,
    namespace: NS,
    pod: "p0-shell",
    container: "shell",
    command: ["/definitely-missing-p1-shell"],
    tty: true,
    cols: 80,
    rows: 24,
  });
  await waitFor(
    app.page,
    () => app.page.evaluate((id) => (window as any).__e2e.execExits.some((entry: any) => entry.sessionId === id), missingId),
    "missing command exit frame",
  );
  const missingExit = await app.page.evaluate(
    (id) => (window as any).__e2e.execExits.find((entry: any) => entry.sessionId === id),
    missingId,
  );
  expect([126, 127].includes(missingExit.exitCode) || Boolean(missingExit.error)).toBe(true);
});

test("TERM-01: local PTY and cluster terminal use the generated KUBECONFIG", async () => {
  const shell = process.platform === "win32" ? "cmd.exe" : "/bin/sh";
  const localId = `p0-local-${Date.now()}`;
  await mlens(app.page, ["terminal", "create"], { sessionId: localId, shell, cols: 80, rows: 24 });
  await mlens(app.page, ["terminal", "input"], localId, "echo P0_LOCAL\nexit\n");
  await waitFor(
    app.page,
    () =>
      app.page.evaluate(
        (id) => (window as any).__e2e.termData.some((entry: any) => entry.sessionId === id && entry.data.includes("P0_LOCAL")),
        localId,
      ),
    "local PTY output",
  );

  if (process.platform === "win32") return;
  const clusterTerm = `p0-cluster-${Date.now()}`;
  await mlens(app.page, ["terminal", "create"], {
    sessionId: clusterTerm,
    clusterId,
    shell,
    cols: 100,
    rows: 24,
  });
  await mlens(
    app.page,
    ["terminal", "input"],
    clusterTerm,
    `kubectl config current-context\nprintf '__KUBECONFIG__%s\\n' "$KUBECONFIG"\nexit\n`,
  );
  await waitFor(
    app.page,
    () =>
      app.page.evaluate(
        (id) =>
          (window as any).__e2e.termData.some(
            (entry: any) => entry.sessionId === id && entry.data.includes("__KUBECONFIG__/"),
          ),
        clusterTerm,
      ),
    "cluster terminal output",
  );
  const output = await app.page.evaluate(
    (id) =>
      (window as any).__e2e.termData
        .filter((entry: any) => entry.sessionId === id)
        .map((entry: any) => entry.data)
        .join(""),
    clusterTerm,
  );
  expect(output).toContain(CONTEXT);
  expect(output).not.toContain(app.kubeconfigPath);
});

test("PF-01/PF-02: loopback port-forward and occupied-port failure", async () => {
  const podWeb = await readyWebPod();
  kubectl(KUBE, ["wait", "--for=condition=Ready", `pod/${podWeb}`, "-n", NS, "--timeout=60s"]);
  const forward = await mlens<any>(app.page, ["portForward", "start"], {
    clusterId,
    namespace: NS,
    pod: podWeb,
    remotePort: 80,
  });
  expect(forward.localPort).toBeGreaterThan(0);
  const response = await fetch(`http://127.0.0.1:${forward.localPort}/`, { signal: AbortSignal.timeout(10_000) });
  expect(response.status).toBe(200);
  expect(await response.text()).toMatch(/Welcome to nginx|nginx/i);
  await mlens(app.page, ["portForward", "stop"], forward.id);
  await new Promise((resolve) => setTimeout(resolve, 300));
  await expect(fetch(`http://127.0.0.1:${forward.localPort}/`, { signal: AbortSignal.timeout(1500) })).rejects.toBeTruthy();

  const blocker = net.createServer();
  const occupied = await new Promise<number>((resolve, reject) => {
    blocker.once("error", reject);
    blocker.listen(0, "127.0.0.1", () => resolve((blocker.address() as any).port));
  });
  const error = await mlensRejects(app.page, ["portForward", "start"], {
    clusterId,
    namespace: NS,
    pod: podWeb,
    remotePort: 80,
    localPort: occupied,
  });
  await new Promise((resolve) => blocker.close(resolve));
  expect(error).toMatch(/Cannot listen|EADDRINUSE/i);
});

test("MET-01/MET-02: real metrics or explicit unavailability, history contract", async () => {
  const podWeb = await readyWebPod();
  let metricsReady = false;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      kubectl(KUBE, ["top", "pod", podWeb, "-n", NS]);
      metricsReady = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  const metrics = await mlens<any>(app.page, ["metrics", "history"], {
    clusterId,
    kind: "Pod",
    namespace: NS,
    name: podWeb,
  });
  expect(metrics.intervalSeconds).toBe(30);
  expect(metrics.capacity).toBe(120);
  if (!metrics.unavailable) {
    if (metricsReady && metrics.series.length > 0) {
      expect(metrics.series.some((series: any) => series.dataPoints.length >= 1)).toBe(true);
      for (const series of metrics.series) {
        for (const sample of series.dataPoints) {
          expect(Number.isFinite(sample.cpu)).toBe(true);
          expect(Number.isFinite(sample.memory)).toBe(true);
        }
      }
    } else {
      // metrics-server may still be warming up; an empty buffer is honest,
      // synthetic values are not. Never accept invented samples.
      expect(metrics.series.every((series: any) => series.dataPoints.length === 0)).toBe(true);
    }
  }
});

test("MUT-03 (P1): bulk Labels dialog applies multiple labels and keeps selection", async () => {
  await mlens(app.page, ["settings", "update"], {
    labelPresets: { team: "platform", env: "staging" },
  });

  // Open the already-connected cluster through the catalog row.
  await openClusterFromCatalog(app.page);
  await openSidebarKind(app.page, /workloads/i, "Pods");
  await app.page.locator("[data-resource-row]").first().waitFor();

  const rows = app.page.locator("[data-resource-row]");
  const firstRow = rows.nth(0);
  const secondRow = rows.nth(1);
  const firstName = (await firstRow.locator('[role="gridcell"]').nth(1).innerText()).trim();
  const secondName = (await secondRow.locator('[role="gridcell"]').nth(1).innerText()).trim();
  await firstRow.locator('input[type="checkbox"]').check();
  await secondRow.locator('input[type="checkbox"]').check();

  await app.page.getByRole("button", { name: "Labels", exact: true }).click();
  const dialog = app.page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByText("Select visible", { exact: true }).click();
  await dialog.getByRole("button", { name: /^Label 2 · 2 keys$/ }).click();
  await expect(dialog).toBeHidden();

  for (const name of [firstName, secondName]) {
    const labels = kubectlJSON(KUBE, ["get", "pod", name, "-n", NS]).metadata.labels ?? {};
    expect(labels).toMatchObject({ team: "platform", env: "staging" });
  }
  // The selection stays after the annotation/label merge patch.
  await expect(app.page.getByText(/2 selected/).first()).toBeVisible();
});

test("HELM-01/P1: release list/detail and rollback create a new revision", async () => {
  const releases = await mlens<any>(app.page, ["helm", "list"], { clusterId, namespace: NS });
  const release = releases.find((entry: any) => entry.name === "p0-release");
  if (!release) return; // helm CLI unavailable during fixture setup
  const detail = await mlens<any>(app.page, ["helm", "get"], { clusterId, namespace: NS, name: "p0-release" });
  expect(detail.revision).toBeGreaterThanOrEqual(1);
  expect(detail.manifest).toMatch(/ConfigMap|p0-helm-config/);
  expect(Array.isArray(detail.resources)).toBe(true);
  const rolled = await mlens<any>(app.page, ["helm", "rollback"], {
    clusterId,
    namespace: NS,
    name: "p0-release",
    revision: 1,
  });
  expect(rolled.revision ?? rolled.revisions?.[0]?.revision).toBeGreaterThan(1);
});
