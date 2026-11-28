/**
 * Local file names for Pod downloads. Container names may contain characters
 * that are invalid locally (notably `\ : * ? " < > |` on Windows).
 */
export function localFileName(base: string, isDirectory: boolean): string {
  const safe = base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim() || "download";
  return isDirectory ? `${safe}.tar.gz` : safe;
}
