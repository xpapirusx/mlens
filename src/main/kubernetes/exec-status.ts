/**
 * Shared parsing of the Kubernetes exec status frame and socket failures.
 *
 * The status frame is a `metav1.Status`: the process exit code lives in
 * `details.causes[reason=ExitCode]`, not in `code` (which is the HTTP-ish
 * status and usually absent). Reporting `code ?? 0` made every `exit 7` look
 * like a clean exit.
 */
export interface ExecStatus {
  status?: string;
  message?: string;
  reason?: string;
  details?: { causes?: Array<{ reason?: string; message?: string }> };
}

export function readExecStatus(status: ExecStatus | undefined): {
  exitCode: number | null;
  error?: string;
} {
  if (!status) return { exitCode: 0 };
  const cause = status.details?.causes?.find((entry) => entry.reason === "ExitCode");
  const parsed = cause?.message !== undefined ? Number(cause.message) : NaN;
  // A real process exit (including a non-zero one) carries an ExitCode cause.
  if (Number.isInteger(parsed)) return { exitCode: parsed };
  // Everything else is an API/runtime failure (missing binary, denied
  // subresource, container gone): there is no meaningful process exit code.
  if (status.status === "Failure") {
    return { exitCode: null, error: status.message ?? status.reason ?? "The exec session failed." };
  }
  return { exitCode: 0 };
}

/** ws surfaces some failures as an Error-like event instead of an Error. */
export function socketErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return String(error);
}
