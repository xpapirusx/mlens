import { describe, expect, it } from "vitest";
import type { KubeObject } from "@shared/types";
import { deleteModesFor } from "../../src/renderer/lib/delete-modes";

const object = (patch: Record<string, unknown> = {}): KubeObject =>
  ({
    apiVersion: "v1",
    kind: "ConfigMap",
    metadata: { name: "x", namespace: "default", ...(patch.metadata as object) },
    ...patch,
  }) as KubeObject;

describe("deleteModesFor", () => {
  it("offers only Delete on a generic resource that is not terminating", () => {
    expect(deleteModesFor(object(), "ConfigMap")).toEqual(["delete"]);
    expect(
      deleteModesFor(object({ metadata: { finalizers: ["example.com/hold"] } }), "VSTask"),
    ).toEqual(["delete"]);
  });

  it("offers Force Finalize for a terminating generic resource with finalizers", () => {
    expect(
      deleteModesFor(
        object({
          metadata: { deletionTimestamp: "2026-11-26T09:04:39Z", finalizers: ["example.com/hold"] },
        }),
        "VSTask",
      ),
    ).toEqual(["force_finalize"]);
  });

  it("offers Delete for a terminating generic resource without finalizers", () => {
    expect(
      deleteModesFor(object({ metadata: { deletionTimestamp: "2026-11-26T09:04:39Z" } }), "VSTask"),
    ).toEqual(["delete"]);
  });

  it("offers Force Delete and Delete for a running Pod", () => {
    expect(
      deleteModesFor(
        object({ spec: { terminationGracePeriodSeconds: 30 }, status: { phase: "Running" } }),
        "Pod",
      ),
    ).toEqual(["force_delete", "delete"]);
  });

  it("offers only Delete for a finished Pod", () => {
    expect(deleteModesFor(object({ status: { phase: "Succeeded" } }), "Pod")).toEqual(["delete"]);
  });

  it("offers Force Finalize for a terminating Pod with finalizers", () => {
    expect(
      deleteModesFor(
        object({
          metadata: { deletionTimestamp: "2026-11-26T09:04:39Z", finalizers: ["example.com/hold"] },
          status: { phase: "Running" },
        }),
        "Pod",
      ),
    ).toEqual(["force_finalize"]);
  });

  it("offers Force Delete for a terminating Pod whose containers still run", () => {
    expect(
      deleteModesFor(
        object({
          metadata: { deletionTimestamp: "2026-11-26T09:04:39Z" },
          status: {
            phase: "Running",
            containerStatuses: [{ state: { running: { startedAt: "2026-11-26T09:00:00Z" } } }],
          },
        }),
        "Pod",
      ),
    ).toEqual(["force_delete"]);
  });
});
