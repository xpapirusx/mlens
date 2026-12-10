import { describe, expect, it } from "vitest";
import { splitYamlDocuments, yamlDocumentLabel } from "../../src/renderer/lib/yaml-documents";

describe("YAML document split", () => {
  it("splits multi-document manifests and reads kind/name", () => {
    const docs = splitYamlDocuments(`apiVersion: v1
kind: ConfigMap
metadata:
  name: bonus-envs
---
apiVersion: v1
kind: Service
metadata:
  name: web
`);
    expect(docs).toHaveLength(2);
    expect(docs[0]).toMatchObject({ kind: "ConfigMap", name: "bonus-envs" });
    expect(docs[1]).toMatchObject({ kind: "Service", name: "web" });
    expect(yamlDocumentLabel(docs[0], 0)).toBe("ConfigMap · bonus-envs");
  });

  it("keeps a single document intact and ignores non-separator lines", () => {
    const docs = splitYamlDocuments("kind: ConfigMap\ndata:\n  note: |\n    --- inside\n");
    expect(docs).toHaveLength(1);
    expect(docs[0].text).toContain("--- inside");
  });

  it("labels a document without metadata", () => {
    expect(yamlDocumentLabel({ text: "foo: bar" }, 3)).toBe("Document · #4");
  });
});
