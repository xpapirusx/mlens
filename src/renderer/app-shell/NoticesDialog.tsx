import notices from "../../../THIRD_PARTY_NOTICES.md?raw";
import { Modal } from "../design-system/components/Modal";

/** Help → Third-party notices: the bundled notice file, read-only. */
export function NoticesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Third-party notices"
      subtitle="Licenses and attribution for bundled work"
      width={860}
    >
      <pre className="max-h-[calc(100vh-16rem)] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-theme-border bg-theme-base p-3 font-mono text-[calc(11px*var(--font-scale))] leading-5 text-theme-text-secondary">
        {notices}
      </pre>
    </Modal>
  );
}
