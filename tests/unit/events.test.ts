import { describe, expect, it } from "vitest";
import type { KubeObject } from "@shared/types";
import { eventFacts, eventFieldSelector, eventTimestampValue } from "../../src/renderer/lib/events";

const coreEvent = {
  apiVersion: "v1",
  kind: "Event",
  metadata: {
    name: "web.1",
    namespace: "default",
    creationTimestamp: "2026-01-01T00:00:00Z",
  },
  involvedObject: { kind: "Pod", name: "web-1", namespace: "default", uid: "uid-1" },
  reason: "Started",
  message: "Started container app",
  type: "Normal",
  count: 3,
  firstTimestamp: "2026-01-01T00:00:00Z",
  lastTimestamp: "2026-01-01T00:05:00Z",
  source: { component: "kubelet", host: "node-1" },
} as unknown as KubeObject;

const typedEvent = {
  apiVersion: "events.k8s.io/v1",
  kind: "Event",
  metadata: {
    name: "api.1",
    namespace: "prod",
    creationTimestamp: "2026-01-02T00:00:00Z",
  },
  regarding: { kind: "Deployment", name: "api", namespace: "prod", uid: "uid-2" },
  reason: "ScalingReplicaSet",
  note: "Scaled up replica set api-1 to 3",
  type: "Warning",
  eventTime: "2026-01-02T00:00:00.000000Z",
  series: { count: 7, lastObservedTime: "2026-01-02T00:10:00.000000Z" },
  deprecatedCount: 2,
  deprecatedSource: { component: "deployment-controller", host: "node-2" },
  reportingController: "deployment-controller",
  reportingInstance: "node-2",
} as unknown as KubeObject;

describe("eventFacts", () => {
  it("reads core/v1 events", () => {
    const facts = eventFacts(coreEvent);
    expect(facts.type).toBe("Normal");
    expect(facts.reason).toBe("Started");
    expect(facts.message).toBe("Started container app");
    expect(facts.count).toBe(3);
    expect(facts.timestamp).toBe("2026-01-01T00:05:00Z");
    expect(facts.regarding).toMatchObject({
      kind: "Pod",
      name: "web-1",
      namespace: "default",
      uid: "uid-1",
    });
    expect(facts.source).toEqual({ component: "kubelet", host: "node-1" });
  });

  it("prefers events.k8s.io series over deprecated fields", () => {
    const facts = eventFacts(typedEvent);
    expect(facts.type).toBe("Warning");
    expect(facts.message).toBe("Scaled up replica set api-1 to 3");
    expect(facts.count).toBe(7);
    expect(facts.timestamp).toBe("2026-01-02T00:10:00.000000Z");
    expect(eventTimestampValue(facts)).toBe(Date.parse("2026-01-02T00:10:00.000Z"));
    expect(facts.regarding).toMatchObject({ kind: "Deployment", name: "api", namespace: "prod" });
    expect(facts.source).toEqual({ component: "deployment-controller", host: "node-2" });
  });

  it("falls back to one when no count is reported", () => {
    const facts = eventFacts({
      apiVersion: "v1",
      kind: "Event",
      metadata: { name: "x", namespace: "default" },
      involvedObject: { name: "pod" },
    } as unknown as KubeObject);
    expect(facts.count).toBe(1);
    expect(facts.timestamp).toBeUndefined();
    expect(eventTimestampValue(facts)).toBe(0);
  });
});

describe("eventFieldSelector", () => {
  it("uses the object UID when available", () => {
    expect(eventFieldSelector("Pod", "web", "uid-1")).toBe("involvedObject.uid=uid-1");
  });

  it("falls back to kind and name", () => {
    expect(eventFieldSelector("Deployment", "api")).toBe(
      "involvedObject.kind=Deployment,involvedObject.name=api",
    );
  });
});
