import type { ResourceKey } from "@shared/types";

/**
 * Unsaved YAML editor state that must outlive the component showing it.
 *
 * The details pane unmounts its inner tab when the user switches away, and a
 * resource switch clears the loaded object (spinner) — both used to re-read the
 * resource and silently drop the buffer. Dock tabs stay mounted, but a tab can
 * still be closed/reopened. This tiny map keeps one draft per surface key so
 * the editor can restore it without an extra GET; it is never sent to main and
 * disappears when the resource is applied, discarded or closed.
 */
export interface YamlDraft {
  value: string;
  baseline: string;
  editing: boolean;
  ignoreServerMetadata: boolean;
}

const DRAFT_LIMIT = 40;
const drafts = new Map<string, YamlDraft>();

/** The details pane: one draft per cluster + resource (shared by split panes). */
export function paneYamlDraftKey(clusterId: string, ref: ResourceKey): string {
  return `pane:${clusterId}|${ref.apiVersion}|${ref.kind}|${ref.namespace ?? ""}|${ref.name}`;
}

/** A bottom-dock YAML tab, addressed by its stable tab id. */
export function dockYamlDraftKey(clusterId: string, tabId: string): string {
  return `dock:${clusterId}|${tabId}`;
}

export function readYamlDraft(key: string): YamlDraft | undefined {
  return drafts.get(key);
}

/**
 * Write-through on every edit. A read-only preview or a discarded/applied edit
 * must not keep an entry alive; re-inserting also refreshes the LRU position.
 */
export function writeYamlDraft(key: string, draft: YamlDraft): void {
  drafts.delete(key);
  if (!draft.editing) return;
  drafts.set(key, draft);
  while (drafts.size > DRAFT_LIMIT) {
    const oldest = drafts.keys().next().value;
    if (oldest === undefined) break;
    drafts.delete(oldest);
  }
}

export function clearYamlDraft(key: string): void {
  drafts.delete(key);
}

/** Connection torn down: nothing unsaved may come back with a reconnect. */
export function clearClusterYamlDrafts(clusterId: string): void {
  for (const key of [...drafts.keys()]) {
    if (key.startsWith(`pane:${clusterId}|`) || key.startsWith(`dock:${clusterId}|`)) {
      drafts.delete(key);
    }
  }
}
