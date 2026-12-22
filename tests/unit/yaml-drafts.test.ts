import { beforeEach, describe, expect, it } from "vitest";
import {
  clearClusterYamlDrafts,
  clearYamlDraft,
  discardYamlDraft,
  dockYamlDraftKey,
  paneYamlDraftKey,
  readYamlDraft,
  writeYamlDraft,
  type YamlDraft,
} from "../../src/renderer/lib/yaml-drafts";

const ref = (name = "web-1") => ({
  apiVersion: "v1",
  kind: "Pod",
  namespace: "default",
  name,
});

const draft = (value: string): YamlDraft => ({
  value,
  baseline: "apiVersion: v1\nkind: Pod\n",
  editing: true,
  ignoreServerMetadata: true,
});

describe("yaml drafts", () => {
  beforeEach(() => {
    clearClusterYamlDrafts("cluster-a");
    clearClusterYamlDrafts("cluster-b");
  });

  it("keys pane drafts by cluster and resource", () => {
    expect(paneYamlDraftKey("cluster-a", ref())).toBe(
      "pane:cluster-a|v1|Pod|default|web-1",
    );
    expect(paneYamlDraftKey("cluster-b", ref())).toBe(
      "pane:cluster-b|v1|Pod|default|web-1",
    );
    expect(paneYamlDraftKey("cluster-a", ref("other"))).not.toBe(
      paneYamlDraftKey("cluster-a", ref()),
    );
  });

  it("restores a draft after the editor unmounts", () => {
    const key = paneYamlDraftKey("cluster-a", ref());
    writeYamlDraft(key, draft("edited"));
    expect(readYamlDraft(key)?.value).toBe("edited");
    // Reading does not consume it: switching away and back happens repeatedly.
    expect(readYamlDraft(key)?.editing).toBe(true);
  });

  it("does not keep a read-only preview", () => {
    const key = paneYamlDraftKey("cluster-a", ref());
    writeYamlDraft(key, draft("first"));
    writeYamlDraft(key, { ...draft("first"), editing: false });
    expect(readYamlDraft(key)).toBeUndefined();
  });

  it("clears when a resource is applied, discarded or its tab closed", () => {
    const key = dockYamlDraftKey("cluster-a", "yaml-1");
    writeYamlDraft(key, draft("edited"));
    clearYamlDraft(key);
    expect(readYamlDraft(key)).toBeUndefined();
  });

  it("discard ignores the editor's unmount flush and still allows a fresh edit", () => {
    const key = paneYamlDraftKey("cluster-a", ref());
    writeYamlDraft(key, draft("edited"));
    discardYamlDraft(key);
    // The closing YamlTab's cleanup writes its last buffer after unmount.
    writeYamlDraft(key, draft("edited"));
    expect(readYamlDraft(key)).toBeUndefined();
    writeYamlDraft(key, draft("fresh"));
    expect(readYamlDraft(key)?.value).toBe("fresh");
  });

  it("disconnect drops only that cluster's drafts", () => {
    const a = paneYamlDraftKey("cluster-a", ref());
    const b = paneYamlDraftKey("cluster-b", ref());
    const dockA = dockYamlDraftKey("cluster-a", "yaml-1");
    writeYamlDraft(a, draft("a"));
    writeYamlDraft(b, draft("b"));
    writeYamlDraft(dockA, draft("dock-a"));

    clearClusterYamlDrafts("cluster-a");

    expect(readYamlDraft(a)).toBeUndefined();
    expect(readYamlDraft(dockA)).toBeUndefined();
    expect(readYamlDraft(b)?.value).toBe("b");
  });

  it("caps the map without dropping the newest draft", () => {
    for (let index = 0; index < 60; index += 1) {
      writeYamlDraft(paneYamlDraftKey("cluster-a", ref(`pod-${index}`)), draft(`v${index}`));
    }
    expect(readYamlDraft(paneYamlDraftKey("cluster-a", ref("pod-0")))).toBeUndefined();
    expect(readYamlDraft(paneYamlDraftKey("cluster-a", ref("pod-59")))?.value).toBe("v59");
  });
});
