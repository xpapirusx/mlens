import { useEffect, useRef, useState } from "react";
import { DiffEditor } from "@monaco-editor/react";
import { editorThemeName } from "../../lib/editor-theme";
import { loadMonaco } from "../../lib/monaco-loader";
import { cn } from "../../lib/cn";
import { useCatalogStore } from "../../stores/catalog-store";

/**
 * Read-only side-by-side YAML diff on stock Monaco — the same editor, theme
 * and font as the YAML tab, so a comparison looks like the rest of mLens.
 * `original` renders on the left, `modified` on the right; the shell decides
 * which resource is which.
 */
export function YamlDiffEditor({
  original,
  modified,
  height = "100%",
  className,
  onStats,
}: {
  original: string;
  modified: string;
  height?: string | number;
  className?: string;
  /** Added/removed line counts from Monaco's diff, for draft-vs-baseline headers. */
  onStats?: (stats: { added: number; removed: number }) => void;
}) {
  // Stable slices only — a derived object in the selector would loop React (#185).
  const yamlTheme = useCatalogStore((state) => state.settings?.yamlThemeOverride);
  const fontScale = useCatalogStore((state) => state.settings?.fontScale);
  const editorFontFamily = useCatalogStore((state) => state.settings?.editorFontFamily);
  const editorFontSize = useCatalogStore((state) => state.settings?.editorFontSize);
  const editorLineNumbers = useCatalogStore((state) => state.settings?.editorLineNumbers);
  const editorMinimap = useCatalogStore((state) => state.settings?.editorMinimap);
  const editorTabSize = useCatalogStore((state) => state.settings?.editorTabSize);
  const fontSize = Math.max(6, Math.round((editorFontSize ?? 12) * (fontScale ?? 1)));
  const fontFamily = `"${editorFontFamily ?? "DM Mono"}", ui-monospace, SFMono-Regular, Menlo, monospace`;
  const statsRef = useRef(onStats);
  statsRef.current = onStats;
  // Monaco is loaded together with the first editor or diff, never at startup.
  const [monacoReady, setMonacoReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void loadMonaco().then(() => {
      if (!cancelled) setMonacoReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className={cn("relative min-h-0 overflow-hidden", className)} style={{ height }}>
      {monacoReady ? (
      <DiffEditor
        height="100%"
        language="yaml"
        original={original}
        modified={modified}
        theme={editorThemeName(yamlTheme || undefined)}
        // Default: dispose both models with the dialog. Keeping them retained a
        // full copy of both YAML documents (Bundles can be megabytes) in
        // Monaco's global model registry after every comparison.
        onMount={(editor) => {
          editor.getOriginalEditor().updateOptions({ tabSize: editorTabSize ?? 2 });
          editor.getModifiedEditor().updateOptions({ tabSize: editorTabSize ?? 2 });
          // Two long YAML documents look identical at the top; jump once to
          // the first change so the coloured diff is actually in view. Monaco
          // computes the diff asynchronously, so poll briefly. Never subscribe
          // to onDidUpdateDiff here: revealFirstDiff() can retrigger layout and
          // loop, leaving the editor blank.
          let timer: number | undefined;
          let attempts = 0;
          const stop = () => {
            if (timer !== undefined) window.clearInterval(timer);
            timer = undefined;
          };
          const schedule = () => {
            stop();
            attempts = 0;
            timer = window.setInterval(() => {
              attempts += 1;
              const changes = editor.getLineChanges();
              if (changes && changes.length > 0) {
                editor.revealFirstDiff();
                stop();
                return;
              }
              if (attempts >= 100) stop();
            }, 100);
          };
          schedule();
          const modelSub = editor.onDidChangeModel(schedule);
          // Report line counts to a draft-vs-baseline header. This subscription
          // never calls revealFirstDiff (that would loop), it only reads.
          const report = () => {
            const changes = editor.getLineChanges() ?? [];
            let added = 0;
            let removed = 0;
            for (const change of changes) {
              if (change.modifiedEndLineNumber > 0) {
                added += change.modifiedEndLineNumber - change.modifiedStartLineNumber + 1;
              }
              if (change.originalEndLineNumber > 0) {
                removed += change.originalEndLineNumber - change.originalStartLineNumber + 1;
              }
            }
            statsRef.current?.({ added, removed });
          };
          report();
          const statsSub = editor.onDidUpdateDiff(report);
          editor.onDidDispose(() => {
            stop();
            modelSub.dispose();
            statsSub.dispose();
          });
        }}
        options={{
          readOnly: true,
          originalEditable: false,
          renderSideBySide: true,
          // Never swap silently to the inline view: a diff is easier to read
          // side by side, and the narrow case should scroll rather than
          // rearrange the same lines into one column.
          useInlineViewWhenSpaceIsLimited: false,
          ignoreTrimWhitespace: true,
          diffAlgorithm: "advanced",
          minimap: { enabled: Boolean(editorMinimap) },
          fontSize,
          lineHeight: fontSize * 1.5,
          fontFamily,
          lineNumbers: editorLineNumbers === false ? "off" : "on",
          scrollBeyondLastLine: false,
          wordWrap: "on",
          folding: true,
          renderLineHighlight: "line",
          scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
          padding: { top: 8, bottom: 8 },
          overviewRulerLanes: 0,
          hideCursorInOverviewRuler: true,
          renderOverviewRuler: false,
          automaticLayout: true,
          contextmenu: true,
          stickyScroll: { enabled: false },
          enableSplitViewResizing: true,
        }}
      />
      ) : null}
    </div>
  );
}
