import { useEffect, useState } from "react";
import { Bug } from "lucide-react";
import type { KubeObject } from "@shared/types";
import { api, call, errorText } from "../../lib/api";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { Field, Select, TextInput } from "../../design-system/components/Form";
import { InlineError } from "../../design-system/components/EmptyState";
import { toast } from "../../design-system/components/Toast";
import { tr } from "../../lib/i18n";

const DEFAULT_DEBUG_IMAGE = "busybox:1.36";

/**
 * `kubectl debug` equivalent: adds an ephemeral container to the running Pod
 * through the Kubernetes API, waits for it, then the caller opens its terminal.
 * Ephemeral containers cannot be removed, so the hint says so before creating.
 */
export function PodDebugDialog({
  open,
  clusterId,
  object,
  onClose,
  onStarted,
}: {
  open: boolean;
  clusterId: string;
  object: KubeObject;
  onClose: () => void;
  onStarted: (container: string) => void;
}) {
  const [image, setImage] = useState(DEFAULT_DEBUG_IMAGE);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const namespace = object.metadata?.namespace;
  const podName = object.metadata?.name ?? "";
  const containers = ((object.spec?.containers ?? []) as Array<{ name?: string }>)
    .map((container) => container.name)
    .filter((name): name is string => Boolean(name));

  useEffect(() => {
    if (!open) {
      setBusy(false);
      setError(null);
      setTarget("");
      setImage(DEFAULT_DEBUG_IMAGE);
    }
  }, [open]);

  const submit = async () => {
    if (!namespace) return;
    setBusy(true);
    setError(null);
    try {
      const result = await call(
        api.pods.debug({
          clusterId,
          namespace,
          pod: podName,
          image: image.trim() || DEFAULT_DEBUG_IMAGE,
          targetContainer: target || undefined,
        }),
      );
      toast.success("Debug container started", result.container);
      onStarted(result.container);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={540}
      title={`Debug ${podName}`}
      subtitle={tr("Adds an ephemeral container to the running Pod, then opens its shell in the dock.")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} disabled={busy || !namespace}>
            <Bug className="h-3.5 w-3.5" />
            {busy ? "Starting…" : "Start debug container"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Debug image" hint="Any image with a POSIX shell. busybox is small and starts quickly.">
          <TextInput
            value={image}
            onChange={(event) => setImage(event.target.value)}
            placeholder={DEFAULT_DEBUG_IMAGE}
            spellCheck={false}
            className="w-56 font-mono"
          />
        </Field>
        <Field
          label="Target container"
          hint="Optional: share the target's process namespace, like kubectl debug --target."
        >
          <Select value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="">{tr("None (isolated debugger)")}</option>
            {containers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="rounded-lg border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[length:var(--type-meta)] leading-relaxed text-status-warning">
          {tr("Kubernetes cannot remove an ephemeral container once it is added. It stays in the Pod until the Pod is recreated; only its shell is closed when the dock tab closes.")}
        </div>
        {error ? <InlineError title={tr("Could not start the debug container")} message={error} /> : null}
      </div>
    </Modal>
  );
}
