/**
 * Best-effort web page for a container image reference. Kubernetes images are
 * not URLs, so this maps the common registries to their human UI and leaves
 * unknown registries unlinked instead of inventing a broken URL.
 */
export function imageWebUrl(image?: string): string | null {
  if (!image) return null;
  // Drop a digest suffix and a registry port before splitting the path.
  const withoutDigest = image.split("@")[0]?.trim() ?? "";
  if (!withoutDigest) return null;
  const firstSlash = withoutDigest.indexOf("/");
  const hasRegistry = firstSlash > 0 && /[.:]/.test(withoutDigest.slice(0, firstSlash));
  const registry = hasRegistry ? withoutDigest.slice(0, firstSlash) : "docker.io";
  const repository = hasRegistry ? withoutDigest.slice(firstSlash + 1) : withoutDigest;
  const withoutTag = repository.replace(/:[^/]+$/, "");
  if (!withoutTag) return null;

  const host = registry.toLowerCase();
  if (
    host === "docker.io" ||
    host === "index.docker.io" ||
    host === "registry-1.docker.io" ||
    host === "registry.hub.docker.com"
  ) {
    // Official images live under `library/`, which Docker Hub exposes as `_`.
    // Images without an explicit namespace (`nginx`) are official too.
    const official = withoutTag.startsWith("library/") || !withoutTag.includes("/");
    const name = withoutTag.replace(/^library\//, "");
    return official
      ? `https://hub.docker.com/_/${encodeURIComponent(name)}`
      : `https://hub.docker.com/r/${withoutTag}`;
  }
  if (host === "ghcr.io" || host === "docker.pkg.github.com") {
    const [owner, ...rest] = withoutTag.split("/");
    const repo = rest.join("/");
    return owner && repo
      ? `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pkgs/container/${encodeURIComponent(repo.split("/").pop() ?? repo)}`
      : `https://github.com/${encodeURIComponent(owner ?? "")}`;
  }
  if (host === "quay.io") {
    return `https://quay.io/repository/${withoutTag}`;
  }
  if (host === "gcr.io" || host.endsWith(".gcr.io")) {
    const [project, ...rest] = withoutTag.split("/");
    return project && rest.length
      ? `https://console.cloud.google.com/gcr/images/${encodeURIComponent(project)}/GLOBAL/${encodeURIComponent(rest.join("/"))}`
      : null;
  }
  if (host === "registry.k8s.io" || host === "k8s.gcr.io") {
    return `https://explore.ggcr.dev/?image=${encodeURIComponent(image)}`;
  }
  if (host === "public.ecr.aws") {
    return `https://gallery.ecr.aws/${withoutTag}`;
  }
  return `https://${registry}/${withoutTag}`;
}
