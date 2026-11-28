import type { KubeObject, ListResourcesRequest } from "@shared/types";
import { api, call } from "./api";

type ListRequest = Omit<ListResourcesRequest, "limit" | "continueToken">;

/**
 * Follows continue tokens up to `maxPages`. The cap is deliberate: a metrics,
 * endpoint or event list in a very large cluster must not pull the whole
 * inventory into the renderer. `truncated` tells the caller the result is partial.
 */
export async function listAllItems(
  request: ListRequest,
  pageSize: number,
  maxPages: number,
): Promise<{ items: KubeObject[]; truncated: boolean }> {
  const items: KubeObject[] = [];
  let token: string | undefined;
  let pages = 0;
  do {
    const page = await call(api.resources.list({ ...request, limit: pageSize, continueToken: token }));
    for (const item of page.items) items.push(item);
    token = page.continueToken;
    pages += 1;
  } while (token && pages < maxPages);
  return { items, truncated: Boolean(token) };
}

/** `labelSelector` text for an equality map (matchLabels / Service selector). */
export function equalitySelector(labels: Record<string, string>): string {
  return Object.entries(labels)
    .map(([key, value]) => `${key}=${value}`)
    .join(",");
}
