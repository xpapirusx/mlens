import { useEffect, useState } from "react";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { tr } from "../../lib/i18n";

export function ScaleDialog({
  open,
  onClose,
  onConfirm,
  title,
  current,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (replicas: number) => void;
  title: string;
  current: number;
  busy?: boolean;
}) {
  const [value, setValue] = useState(String(current));

  useEffect(() => {
    if (open) setValue(String(current));
  }, [open, current]);

  const parsed = Number(value);
  const valid = Number.isInteger(parsed) && parsed >= 0 && parsed <= 10000;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={420}
      title={tr("Scale resource")}
      subtitle={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tr("Cancel")}
          </Button>
          <Button variant="primary" disabled={!valid || busy} onClick={() => onConfirm(parsed)}>
            {busy ? tr("Scaling…") : tr("Scale")}
          </Button>
        </>
      }
    >
      <label className="block text-xs font-medium text-theme-text-secondary" htmlFor="scale-replicas">
        {tr("Replicas")}
      </label>
      <input
        id="scale-replicas"
        type="number"
        min={0}
        value={value}
        autoFocus
        aria-invalid={!valid}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && valid) onConfirm(parsed);
        }}
        className="mt-1 h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 text-sm text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
      />
      <p className="mt-2 text-[length:var(--type-meta)] text-theme-text-tertiary">
        {tr("Uses a merge patch on")} <span className="inline-code">{tr("spec.replicas")}</span>{tr(". Zero scales the workload down.")}
      </p>
      {!valid ? (
        <p className="mt-1 text-[length:var(--type-meta)] text-status-warning">
          {tr("Enter a whole number between 0 and 10000.")}
        </p>
      ) : null}
      <p className="mt-1 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
        {tr("If a HorizontalPodAutoscaler manages this workload, change the HPA instead — a manual scale will be overwritten.")}
      </p>
    </Modal>
  );
}

export function ConfirmActionDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  danger,
  busy,
  error,
  acknowledgeLabel,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  /** Action error rendered inside the dialog instead of only as a toast. */
  error?: string | null;
  /** When set, the confirm button stays disabled until this box is ticked. */
  acknowledgeLabel?: string;
}) {
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    if (open) setAcknowledged(false);
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={440}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tr("Cancel")}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            onClick={onConfirm}
            loading={busy}
            disabled={Boolean(acknowledgeLabel) && !acknowledged}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-theme-text-secondary">{description}</div>
      {error ? (
        <div className="mt-3 rounded-md border border-status-error-border bg-status-error-bg px-3 py-2 text-[length:var(--type-meta)] leading-relaxed text-status-error">
          {error}
        </div>
      ) : null}
      {acknowledgeLabel ? (
        <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-md border border-status-warning-border bg-status-warning-bg p-2.5 text-[length:var(--type-meta)] leading-relaxed text-theme-text-secondary">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-theme-border accent-status-warning"
          />
          <span>{acknowledgeLabel}</span>
        </label>
      ) : null}
    </Modal>
  );
}
