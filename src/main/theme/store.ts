import electron from "electron";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import type {
  CustomTheme,
  ThemeExportResult,
  ThemeFileError,
  ThemeImportResult,
  ThemeList,
} from "@shared/types";
import { parseThemeDocument } from "./parse";

const { app, dialog } = electron;

interface ThemeEntry {
  theme: CustomTheme;
  file: string;
}

const HEADER =
  "# mLens theme (mlens.app/v1). Schema: schemas/mlens-theme-v1.schema.json\n" +
  "# Edit colors only; the app rejects unknown tokens and non-hex values.\n";

/**
 * User themes live as one YAML/JSON file per theme in `<userData>/themes`.
 * Files are watched, so dropping one into the folder applies it without a
 * restart. Built-in themes stay in CSS; this store only owns user themes.
 */
export class ThemeStore {
  private readonly directory: string;
  private watcher: fs.FSWatcher | null = null;
  private timer: NodeJS.Timeout | null = null;
  private readonly listeners = new Set<(list: ThemeList) => void>();
  private readonly pending = new Map<
    string,
    { filePath: string; theme: CustomTheme }
  >();

  constructor() {
    this.directory = path.join(app.getPath("userData"), "themes");
  }

  start(): void {
    this.ensureDirectory();
    try {
      this.watcher = fs.watch(this.directory, { persistent: false }, () => this.schedule());
    } catch {
      // A missing/inaccessible folder is reported by list(); no watcher.
    }
  }

  stop(): void {
    this.watcher?.close();
    this.watcher = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  onChange(callback: (list: ThemeList) => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  list(): ThemeList {
    this.ensureDirectory();
    const themes: CustomTheme[] = [];
    const errors: ThemeFileError[] = [];
    for (const entry of this.entries()) {
      if ("error" in entry) errors.push(entry);
      else themes.push(entry.theme);
    }
    themes.sort((left, right) => left.spec.displayName.localeCompare(right.spec.displayName));
    errors.sort((left, right) => left.file.localeCompare(right.file));
    return { themes, errors };
  }

  importTheme(): ThemeImportResult {
    const result = dialog.showOpenDialogSync({
      title: "Import an mLens theme",
      properties: ["openFile"],
      filters: [
        { name: "mLens theme", extensions: ["yaml", "yml", "json"] },
        { name: "All files", extensions: ["*"] },
      ],
    });
    if (!result || result.length === 0) return { status: "canceled" };
    const filePath = result[0]!;
    try {
      if (fs.statSync(filePath).size > 1_000_000) {
        return { status: "invalid", error: "Theme files are limited to 1 MB" };
      }
      const text = fs.readFileSync(filePath, "utf8");
      const theme = parseThemeDocument(text);
      const existing = this.entries().find(
        (entry) => !("error" in entry) && entry.theme.metadata.name === theme.metadata.name,
      );
      const target = path.join(this.directory, `${theme.metadata.name}.yaml`);
      if ((existing && !("error" in existing)) || fs.existsSync(target)) {
        const importId = randomUUID();
        this.pending.set(importId, { filePath, theme });
        return {
          status: "conflict",
          displayName:
            existing && !("error" in existing)
              ? existing.theme.spec.displayName
              : theme.spec.displayName,
          importId,
        };
      }
      this.writeTheme(theme, filePath);
      this.emit();
      return { status: "imported", theme };
    } catch (error) {
      return { status: "invalid", error: error instanceof Error ? error.message : String(error) };
    }
  }

  confirmImport(request: { importId: string; replace: boolean }): ThemeImportResult {
    const pending = this.pending.get(request.importId);
    if (!pending) return { status: "invalid", error: "This import is no longer pending" };
    this.pending.delete(request.importId);
    if (!request.replace) return { status: "canceled" };
    try {
      // Replacing removes the old file for the same theme name, wherever it is.
      for (const entry of this.entries()) {
        if ("error" in entry) continue;
        if (entry.theme.metadata.name !== pending.theme.metadata.name) continue;
        try {
          fs.rmSync(entry.file, { force: true });
        } catch {
          // The write below still targets <name>.yaml; a stale duplicate would
          // surface as an invalid-file row rather than overwrite silently.
        }
      }
      this.writeTheme(pending.theme, pending.filePath);
      this.emit();
      return { status: "imported", theme: pending.theme };
    } catch (error) {
      return { status: "invalid", error: error instanceof Error ? error.message : String(error) };
    }
  }

  exportTheme(name: string): ThemeExportResult {
    const entry = this.entries().find(
      (item) => !("error" in item) && item.theme.metadata.name === name,
    );
    if (!entry || "error" in entry) return { status: "invalid", error: "Theme not found" };
    const result = dialog.showSaveDialogSync({
      title: `Export ${entry.theme.spec.displayName}`,
      defaultPath: `${name}.yaml`,
      filters: [{ name: "mLens theme", extensions: ["yaml"] }],
    });
    if (!result) return { status: "canceled" };
    try {
      fs.writeFileSync(result, HEADER + stringifyYaml(entry.theme, { lineWidth: 0 }), {
        encoding: "utf8",
        mode: 0o600,
      });
      return { status: "exported", path: result };
    } catch (error) {
      return { status: "invalid", error: error instanceof Error ? error.message : String(error) };
    }
  }

  removeTheme(name: string): { removed: boolean } {
    const entry = this.entries().find(
      (item) => !("error" in item) && item.theme.metadata.name === name,
    );
    if (!entry || "error" in entry) return { removed: false };
    try {
      fs.rmSync(entry.file, { force: true });
      this.emit();
      return { removed: true };
    } catch {
      return { removed: false };
    }
  }

  private ensureDirectory(): void {
    try {
      fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    } catch {
      // list() will produce an empty result; import/export report their own error.
    }
  }

  private entries(): Array<ThemeEntry | ThemeFileError> {
    this.ensureDirectory();
    let names: string[];
    try {
      names = fs.readdirSync(this.directory);
    } catch {
      return [];
    }
    const out: Array<ThemeEntry | ThemeFileError> = [];
    for (const name of names) {
      if (!/\.(ya?ml|json)$/i.test(name)) continue;
      const file = path.join(this.directory, name);
      try {
        if (fs.statSync(file).size > 1_000_000) throw new Error("Theme files are limited to 1 MB");
        const theme = parseThemeDocument(fs.readFileSync(file, "utf8"));
        out.push({ theme, file });
      } catch (error) {
        out.push({ file: name, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return out;
  }

  private writeTheme(theme: CustomTheme, _source: string): void {
    this.ensureDirectory();
    const target = path.join(this.directory, `${theme.metadata.name}.yaml`);
    fs.writeFileSync(target, HEADER + stringifyYaml(theme, { lineWidth: 0 }), {
      encoding: "utf8",
      mode: 0o600,
    });
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.emit();
    }, 150);
  }

  private emit(): void {
    const list = this.list();
    for (const listener of this.listeners) listener(list);
  }
}
