import notices from "../../../docs/THIRD_PARTY_NOTICES.md?raw";
import { Modal } from "../design-system/components/Modal";
import { tr } from "../lib/i18n";

/** Help → Third-party notices: the bundled notice file, read-only. */
export function NoticesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr("Third-party notices")}
      subtitle={tr("Licenses and attribution for bundled work")}
      width={860}
    >
      <pre className="max-h-[calc(100vh-16rem)] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-theme-border bg-theme-base p-3 font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-secondary">
        {notices}
      </pre>
    </Modal>
  );
}
