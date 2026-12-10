/** One `---`-separated YAML document in a pasted multi-document manifest. */
export interface YamlDocument {
  text: string;
  kind?: string;
  name?: string;
}

function firstMatch(text: string, pattern: RegExp): string | undefined {
  return pattern.exec(text)?.[1]?.trim();
}

/**
 * Split a manifest on line-start `---` separators. This is intentionally a
 * source-level split: the diff must show the original text, not a re-serialized
 * AST. Block scalars containing a literal indented `---` are not separators.
 */
export function splitYamlDocuments(text: string): YamlDocument[] {
  const parts: string[] = [];
  let current: string[] = [];
  for (const line of text.split("\n")) {
    if (/^---\s*(?:#.*)?$/.test(line)) {
      if (current.join("\n").trim()) parts.push(current.join("\n"));
      current = [];
      continue;
    }
    current.push(line);
  }
  if (current.join("\n").trim()) parts.push(current.join("\n"));
  return (parts.length > 0 ? parts : [text]).map((part) => ({
    text: part.trimEnd(),
    kind: firstMatch(part, /^kind:\s*([^\s#]+)/m),
    name: firstMatch(part, /^\s{2}name:\s*([^\s#]+)/m) ?? firstMatch(part, /^name:\s*([^\s#]+)/m),
  }));
}

export function yamlDocumentLabel(document: YamlDocument, index: number): string {
  const kind = document.kind ?? "Document";
  return document.name ? `${kind} · ${document.name}` : `${kind} · #${index + 1}`;
}
