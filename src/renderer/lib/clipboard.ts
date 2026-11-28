import { toast } from "../design-system/components/Toast";

/**
 * One clipboard path for every explicit Copy button: write, then confirm with
 * a toast (or report a blocked clipboard). Inline checkmarks can stay in the
 * calling component, but the user-visible confirmation is consistent.
 */
export function copyText(text: string, message = "Copied to clipboard"): void {
  void navigator.clipboard.writeText(text).then(
    () => toast.success(message),
    () => toast.error("Cannot access the clipboard"),
  );
}
