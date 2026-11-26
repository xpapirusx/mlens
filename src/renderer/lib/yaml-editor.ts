/**
 * Pure metrics for the Monaco YAML editor. `lineHeight: 0` lets Monaco measure
 * the font itself; when a web font loads late (or the dock mounts hidden) that
 * measurement drifts and the cursor/selection no longer matches the rendered
 * text. A fixed line height keeps hit-testing stable.
 */
export function yamlEditorLineHeight(fontSize: number): number {
  return Math.max(fontSize + 4, Math.round(fontSize * 1.5));
}

/** A safe YAML tab width: the configured value, or 2 spaces. */
export function yamlEditorTabSize(configured: number | undefined): number {
  if (!Number.isInteger(configured) || !configured || configured < 1 || configured > 8) return 2;
  return configured;
}

/** VSCode-like YAML indentation: fixed spaces, no format-on-paste/type. */
export function yamlEditorIndentOptions(configured: number | undefined) {
  return {
    detectIndentation: false,
    insertSpaces: true,
    tabSize: yamlEditorTabSize(configured),
    autoIndent: "full" as const,
    formatOnPaste: false,
    formatOnType: false,
  };
}
