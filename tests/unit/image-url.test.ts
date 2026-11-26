import { describe, expect, it } from "vitest";
import { imageWebUrl } from "../../src/renderer/lib/image-url";

describe("imageWebUrl", () => {
  it("links official Docker Hub images to the _ page", () => {
    expect(imageWebUrl("nginx:1.27")).toBe("https://hub.docker.com/_/nginx");
    expect(imageWebUrl("docker.io/library/redis@sha256:abc")).toBe("https://hub.docker.com/_/redis");
  });

  it("links namespaced Docker Hub, GHCR, Quay and GCR images", () => {
    expect(imageWebUrl("bitnami/nginx:latest")).toBe("https://hub.docker.com/r/bitnami/nginx");
    expect(imageWebUrl("ghcr.io/skyhook-io/radar:1.0")).toBe(
      "https://github.com/skyhook-io/radar/pkgs/container/radar",
    );
    expect(imageWebUrl("quay.io/org/app:v2")).toBe("https://quay.io/repository/org/app");
    expect(imageWebUrl("gcr.io/project/app:v1")).toBe(
      "https://console.cloud.google.com/gcr/images/project/GLOBAL/app",
    );
    expect(imageWebUrl("public.ecr.aws/nginx/nginx:latest")).toBe("https://gallery.ecr.aws/nginx/nginx");
  });

  it("keeps an unknown registry as a best-effort page and never invents one for empty input", () => {
    expect(imageWebUrl("registry.example.com/team/app:1.0")).toBe(
      "https://registry.example.com/team/app",
    );
    expect(imageWebUrl("")).toBeNull();
    expect(imageWebUrl(undefined)).toBeNull();
  });
});
