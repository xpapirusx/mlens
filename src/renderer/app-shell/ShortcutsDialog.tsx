import { Modal } from "../design-system/components/Modal";
import { Button } from "../design-system/components/Button";
import { shortcutGroups, shortcutSequences, shortcutText } from "../lib/shortcuts";
import { tr } from "../lib/i18n";

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Labels come from lib/shortcuts.ts, so the sheet spells ⌘ on macOS and
  // Ctrl/Alt/Shift on Windows/Linux instead of hard-coding one platform.
  const groups = shortcutGroups();
  return (
    <Modal
      open={open}
      onClose={onClose}
      width={820}
      title={tr("Keyboard shortcuts")}
      subtitle={`The same sheet is available with ${shortcutText("?")}`}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {tr("Close")}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {groups.map((group) => (
          <section key={group.title}>
            <div className="mb-1.5 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">
              {group.title}
            </div>
            <div className="overflow-hidden rounded-md border border-theme-border">
              {group.rows.map((row) => (
                <div
                  key={`${group.title}-${row.label}`}
                  className="flex items-center gap-2 border-b border-theme-border-subtle px-2.5 py-1.5 last:border-0"
                >
                  <span className="flex shrink-0 items-center gap-1">
                    {shortcutSequences(row.keys).map((sequence, index) => (
                      <span key={`${row.keys}-${index}`} className="flex items-center gap-1">
                        {index > 0 ? (
                          <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">
                            {row.chain ?? "then"}
                          </span>
                        ) : null}
                        {sequence.map((token, tokenIndex) => (
                          <kbd key={`${token}-${tokenIndex}`} className="kbd">
                            {token}
                          </kbd>
                        ))}
                      </span>
                    ))}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[length:var(--type-meta)] text-theme-text-secondary">{row.label}</span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Modal>
  );
}
