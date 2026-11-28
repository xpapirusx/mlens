import { loader } from "@monaco-editor/react";

type MonacoModule = typeof import("./monaco");

let loading: Promise<MonacoModule> | null = null;

/**
 * Monaco (≈ the editor core, YAML, find/folding contributions and 35 themes) is
 * loaded on the first YAML editor or diff, not at app start. The editor
 * components render their content only after this resolves, so the
 * `@monaco-editor/react` loader is always configured with the local instance
 * before it mounts.
 */
export function loadMonaco(): Promise<MonacoModule> {
  loading ??= import("./monaco").then((module) => {
    loader.config({ monaco: module.monaco });
    return module;
  });
  return loading;
}
