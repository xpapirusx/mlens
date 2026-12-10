import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import Editor, { type Monaco } from "@monaco-editor/react";
import { editorThemeName } from "../../lib/editor-theme";
import { loadMonaco } from "../../lib/monaco-loader";
import { monoFontStack } from "../../lib/fonts";
import { yamlEditorIndentOptions, yamlEditorLineHeight } from "../../lib/yaml-editor";
import { cn } from "../../lib/cn";
import { useCatalogStore } from "../../stores/catalog-store";

interface YamlEditorProps {
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  height?: string | number;
  className?: string;
  fileName?: string;
  /** Monaco language id; defaults to yaml. */
  language?: string;
}

export interface YamlEditorHandle {
  /** Opens Monaco's find widget (Ctrl+F), replace row hidden. */
  openFind: () => void;
  /** Opens Monaco's find widget with the replace row visible. */
  openReplace: () => void;
  /** Moves the cursor to a 1-based line and reveals it in the middle. */
  revealLine: (line: number) => void;
}

type EditorInstance = Parameters<NonNullable<React.ComponentProps<typeof Editor>["onMount"]>>[0];

/**
 * YAML editing on stock Monaco. The find contribution is registered in
 * `lib/monaco.ts`, so Ctrl/Cmd+F opens Monaco's own widget — match case,
 * whole word, **regex**, the `n of m` counter, next/previous and replace —
 * exactly as in Radar. Replace stays disabled while the editor is read-only.
 */
export const YamlEditor = forwardRef<YamlEditorHandle, YamlEditorProps>(function YamlEditor(
  { value, onChange, readOnly = true, height = "100%", className, language = "yaml" },
  ref,
) {
  const yamlTheme = useCatalogStore((state) => state.settings?.yamlThemeOverride);
  const editorTheme = editorThemeName(yamlTheme || undefined);
  // Stable slices only — a derived object in the selector would loop React (#185).
  const fontScale = useCatalogStore((state) => state.settings?.fontScale);
  const editorFontFamily = useCatalogStore((state) => state.settings?.editorFontFamily);
  const editorFontSize = useCatalogStore((state) => state.settings?.editorFontSize);
  const editorLineNumbers = useCatalogStore((state) => state.settings?.editorLineNumbers);
  const editorMinimap = useCatalogStore((state) => state.settings?.editorMinimap);
  const editorTabSize = useCatalogStore((state) => state.settings?.editorTabSize);
  // Monaco wants px; the configured size is the base, the global font scale
  // multiplies it just like every other text surface.
  const fontSize = Math.max(6, Math.round((editorFontSize ?? 12) * (fontScale ?? 1)));
  const fontFamily = editorFontFamily ?? "DM Mono";
  // A fixed line height keeps cursor/selection hit-testing stable even when a
  // web font is measured before it finishes loading. `lineHeight: 0` (Monaco's
  // auto mode) was the source of the off-by-a-line selection bug.
  const lineHeight = yamlEditorLineHeight(fontSize);

  const editorRef = useRef<EditorInstance | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  // Monaco is a large module: load it with the first editor, not at app start.
  // The wrapper keeps its box so the dialog/dock layout does not jump.
  const [monacoApi, setMonacoApi] = useState<typeof import("../../lib/monaco")["monaco"] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadMonaco().then((module) => {
      if (!cancelled) setMonacoApi(module.monaco);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const openFind = () => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    editor.trigger("mlens", "actions.find", null);
  };

  const openReplace = () => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    editor.trigger("mlens", "editor.action.startFindReplaceAction", null);
  };

  useImperativeHandle(ref, () => ({
    openFind,
    openReplace,
    revealLine: (line: number) => {
      const editor = editorRef.current;
      if (!editor) return;
      const model = editor.getModel();
      if (model) {
        const target = Math.min(Math.max(1, line), model.getLineCount());
        editor.setPosition({ lineNumber: target, column: 1 });
        editor.revealLineInCenter(target);
      }
      editor.focus();
    },
  }));

  useEffect(() => {
    // Re-layout when the container becomes visible (dock/drawer transitions).
    const timer = window.setTimeout(() => editorRef.current?.layout(), 80);
    return () => window.clearTimeout(timer);
  }, [value]);

  // The dock can mount the editor while its tab is hidden (width/height 0), and
  // a web font may load after Monaco has measured it. Both leave the cursor and
  // selection offset from the rendered text until the editor is re-measured.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !monacoApi) return;
    const layout = () => editorRef.current?.layout();
    const observer = new ResizeObserver(layout);
    observer.observe(host);
    const onFontsReady = () => {
      monacoApi.editor.remeasureFonts();
      layout();
    };
    void document.fonts?.ready.then(onFontsReady);
    window.addEventListener("resize", layout);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", layout);
    };
  }, [fontFamily, fontSize, monacoApi]);

  // Ctrl/Cmd+F outside the editor textarea (toolbar buttons, gutter clicks)
  // still opens the widget. Events Monaco already consumed are skipped so the
  // key is never handled twice.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "f") return;
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.altKey || event.shiftKey) return;
      if (event.defaultPrevented) return;
      event.preventDefault();
      openFind();
    };
    host.addEventListener("keydown", onKeyDown);
    return () => host.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={hostRef} className={cn("relative min-h-0 overflow-hidden", className)} style={{ height }}>
      {monacoApi ? (
      <Editor
        height="100%"
        defaultLanguage={language}
        theme={editorTheme}
        value={value}
        onChange={(next) => onChange?.(next ?? "")}
        onMount={(editor) => {
          editorRef.current = editor;
        }}
        beforeMount={(instance: Monaco) => {
          instance.editor.setTheme(editorTheme);
        }}
        options={{
          readOnly,
          domReadOnly: readOnly,
          minimap: { enabled: Boolean(editorMinimap) },
          fontSize,
          lineHeight,
          fontFamily: monoFontStack(fontFamily),
          lineNumbers: editorLineNumbers === false ? "off" : "on",
          ...yamlEditorIndentOptions(editorTabSize),
          scrollBeyondLastLine: false,
          wordWrap: "on",
          folding: true,
          renderLineHighlight: "line",
          scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
          padding: { top: 8, bottom: 8 },
          overviewRulerLanes: 0,
          hideCursorInOverviewRuler: true,
          automaticLayout: true,
          contextmenu: true,
          stickyScroll: { enabled: false },
        }}
      />
      ) : null}
    </div>
  );
});
