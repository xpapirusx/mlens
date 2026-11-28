import { Exec } from "@kubernetes/client-node";
import { PassThrough, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  PodFilesDownloadRequest,
  PodFilesRequest,
  PodFilesListResult,
  PodFilesReadResult,
} from "@shared/types";
import type { ClusterConnection } from "./session";
import { readExecStatus, socketErrorMessage, type ExecStatus } from "./exec-status";
import { normalizePodPath } from "@shared/pod-path";
import {
  parsePodFileListing,
  POD_CAT_SCRIPT,
  POD_HEAD_SCRIPT,
  POD_LIST_SCRIPT,
  POD_TAR_SCRIPT,
} from "./pod-files-parse";

/** A directory with more entries than this is refused instead of stalling the UI. */
const LIST_OUTPUT_LIMIT = 8 * 1024 * 1024;
const LIST_TIMEOUT_MS = 30_000;
const STDERR_LIMIT = 128 * 1024;
const PREVIEW_LIMIT = 2 * 1024 * 1024;
const PREVIEW_TIMEOUT_MS = 30_000;
const CANCELLED = "__pod-files-cancelled__";

export { CANCELLED as POD_FILES_CANCELLED };

type ExecSocket = {
  close: () => void;
  on?: (event: string, listener: (code?: number) => void) => void;
};

/**
 * Pod file browser transport.
 *
 * Kubernetes has no filesystem API: browsing a container is `pods/exec` plus
 * the utilities inside the image, exactly what `kubectl cp` does. Everything
 * runs in the main process over the cluster's authenticated KubeConfig — no
 * kubectl, no credentials in the renderer, no arbitrary filesystem access.
 *
 * Listing/download use `tty: false`, so stdout is binary-safe (a tty would
 * translate newlines and corrupt binaries).
 */
export class PodFiles {
  private readonly active = new Map<string, { clusterId: string; cancel: (reason: string) => void }>();

  constructor(private readonly getConnection: (clusterId: string) => ClusterConnection) {}

  async list(request: PodFilesRequest): Promise<PodFilesListResult> {
    const directory = normalizePodPath(request.path);
    const stdout = new TextSink(LIST_OUTPUT_LIMIT);
    const stderr = new TextSink(STDERR_LIMIT);
    const run = this.start(
      request,
      ["/bin/sh", "-c", POD_LIST_SCRIPT, "podfiles", directory],
      stdout,
      stderr,
    );
    const timer = setTimeout(() => run.cancel("Listing the directory timed out."), LIST_TIMEOUT_MS);
    try {
      await run.done;
    } finally {
      clearTimeout(timer);
    }
    if (stdout.overflow) {
      throw new Error(
        `${directory} has too many entries to list (over ${Math.round(LIST_OUTPUT_LIMIT / 1024 / 1024)} MB of output). Open a subdirectory instead.`,
      );
    }
    return { path: directory, entries: parsePodFileListing(stdout.text()) };
  }

  /**
   * Read a bounded UTF-8 preview for the Monaco viewer. `head -c` stops the
   * transfer at the cap, so a multi-GB log does not cross the exec socket.
   */
  async read(request: PodFilesRequest): Promise<PodFilesReadResult> {
    const full = normalizePodPath(request.path);
    const stdout = new BytesSink(PREVIEW_LIMIT + 1);
    const stderr = new TextSink(STDERR_LIMIT);
    const run = this.start(
      request,
      ["/bin/sh", "-c", POD_HEAD_SCRIPT, "podfiles", String(PREVIEW_LIMIT + 1), full],
      stdout,
      stderr,
    );
    const timer = setTimeout(() => run.cancel("Reading the file timed out."), PREVIEW_TIMEOUT_MS);
    try {
      await run.done;
    } finally {
      clearTimeout(timer);
    }
    const all = stdout.buffer();
    const truncated = all.length > PREVIEW_LIMIT;
    const data = truncated ? all.subarray(0, PREVIEW_LIMIT) : all;
    // A NUL byte in the sample is the same heuristic `file` and editors use.
    const binary = data.subarray(0, 8192).includes(0);
    return {
      path: full,
      text: binary ? undefined : data.toString("utf8"),
      binary,
      truncated,
      bytes: data.length,
    };
  }

  /**
   * Stream one file (or a tar.gz of one directory) into `targetPath`. The
   * download goes to a temporary file first, so a failed exec never truncates
   * an existing file the user chose to replace.
   */
  async download(request: PodFilesDownloadRequest, targetPath: string): Promise<{ bytes: number }> {
    const full = normalizePodPath(request.path);
    if (full === "/") throw new Error("The container root cannot be downloaded as a whole.");
    const directory = path.posix.dirname(full);
    const name = path.posix.basename(full);
    if (!name || name === "." || name === "..") {
      throw new Error(`Cannot download ${request.path}.`);
    }

    const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mlens-pod-files-"));
    const tempFile = path.join(tempDir, request.isDirectory ? "download.tar.gz" : "download");
    const stdout = new PassThrough();
    const stderr = new TextSink(STDERR_LIMIT);
    const argv = request.isDirectory
      ? ["/bin/sh", "-c", POD_TAR_SCRIPT, "podfiles", directory, name]
      : ["/bin/sh", "-c", POD_CAT_SCRIPT, "podfiles", full];

    const writePromise = request.isDirectory
      ? pipeline(stdout, createGzip(), fs.createWriteStream(tempFile))
      : pipeline(stdout, fs.createWriteStream(tempFile));

    const run = this.start(request, argv, stdout, stderr);
    this.active.set(request.requestId, {
      clusterId: request.clusterId,
      cancel: run.cancel,
    });

    try {
      await run.done;
      await writePromise;
      const written = await fs.promises.stat(tempFile);
      await fs.promises.copyFile(tempFile, targetPath);
      return { bytes: written.size };
    } catch (error) {
      stdout.destroy();
      await writePromise.catch(() => undefined);
      throw error;
    } finally {
      this.active.delete(request.requestId);
      await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  cancel(requestId: string): void {
    const entry = this.active.get(requestId);
    if (!entry) return;
    this.active.delete(requestId);
    entry.cancel(CANCELLED);
  }

  closeCluster(clusterId: string): void {
    for (const [id, entry] of [...this.active]) {
      if (entry.clusterId !== clusterId) continue;
      this.active.delete(id);
      entry.cancel("The cluster was disconnected.");
    }
  }

  closeAll(): void {
    for (const [id, entry] of [...this.active]) {
      this.active.delete(id);
      entry.cancel("The download was canceled.");
    }
  }

  /** One non-TTY exec whose exit status and stderr are checked by the caller. */
  private start(
    request: PodFilesRequest,
    argv: string[],
    stdout: Writable,
    stderr: TextSink,
  ): { done: Promise<void>; cancel: (reason: string) => void } {
    const connection = this.getConnection(request.clusterId);
    // The commands take no stdin, but Exec only opens the channel when a
    // stream is passed. It stays open until the command finishes so the SDK
    // can attach its listeners before the end event is emitted.
    const stdin = new PassThrough();

    let socket: ExecSocket | undefined;
    let settled = false;
    let cancelled = false;
    let resolveDone!: () => void;
    let rejectDone!: (error: Error) => void;
    const done = new Promise<void>((resolve, reject) => {
      resolveDone = resolve;
      rejectDone = reject;
    });

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      try {
        stdin.end();
      } catch {
        // already ended
      }
      try {
        socket?.close();
      } catch {
        // already closed
      }
      if (error) rejectDone(error);
      else resolveDone();
    };

    const onStatus = (raw: ExecStatus | undefined) => {
      const result = readExecStatus(raw);
      if (result.error) {
        finish(new Error(describePodFilesError(result.error, stderr.text())));
        return;
      }
      if (result.exitCode !== null && result.exitCode !== 0) {
        const detail = stderr.text() || `The command exited with code ${result.exitCode}.`;
        finish(new Error(describePodFilesError(detail, stderr.text())));
        return;
      }
      finish();
    };

    void new Exec(connection.kc)
      .exec(request.namespace, request.pod, request.container, argv, stdout, stderr, stdin, false, onStatus)
      .then((created) => {
        socket = created as unknown as ExecSocket;
        socket?.on?.("close", () => {
          if (cancelled) finish(new Error(CANCELLED));
          else finish(new Error(stderr.text() || "The exec connection closed before the command finished."));
        });
        // The status frame may arrive before this promise resolves.
        if (settled) {
          try {
            socket?.close();
          } catch {
            // already closed
          }
        }
      })
      .catch((error) => {
        finish(new Error(describePodFilesError(socketErrorMessage(error), stderr.text())));
      });

    return {
      done,
      cancel: (reason: string) => {
        cancelled = true;
        finish(new Error(reason));
      },
    };
  }
}

/** Bounded text collector for stdout/stderr and directory listings. */
class TextSink extends Writable {  private readonly chunks: Buffer[] = [];
  private size = 0;
  overflow = false;
  private readonly limit: number;

  constructor(limit: number) {
    super();
    this.limit = limit;
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    if (this.size + chunk.length > this.limit) {
      this.overflow = true;
    } else {
      this.chunks.push(chunk);
      this.size += chunk.length;
    }
    callback();
  }

  text(): string {
    return Buffer.concat(this.chunks).toString("utf8").trim();
  }
}

/** Bounded raw-byte collector for the preview (never trims or re-encodes). */
class BytesSink extends Writable {
  private readonly chunks: Buffer[] = [];
  private size = 0;
  private readonly limit: number;

  constructor(limit: number) {
    super();
    this.limit = limit;
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    if (this.size < this.limit) {
      const take = chunk.subarray(0, this.limit - this.size);
      this.chunks.push(take);
      this.size += take.length;
    }
    callback();
  }

  buffer(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

/**
 * Turn a runtime/exec failure into an actionable message. Distroless images
 * and RBAC denials are the two cases users hit most often.
 */
export function describePodFilesError(message: string, stderr: string): string {
  if (message === CANCELLED) return message;
  const detail = stderr && !message.includes(stderr) ? stderr : "";
  const text = detail ? `${message}\n${detail}` : message;

  if (/exec: .*no such file|executable file not found|stat \/bin\/sh|no such file or directory.*\/bin\/sh/i.test(text)) {
    return `${text}\n\nThis container has no usable /bin/sh. The file browser uses shell utilities inside the container (like kubectl cp); distroless and scratch images do not provide them.`;
  }
  if (/pods?\/exec|forbidden|not allowed/i.test(text)) {
    return `${text}\n\nReading files uses the pods/exec subresource. Your credentials need create access to pods/exec in this namespace.`;
  }
  if (/\btar\b.*(not found|no such file|executable file not found)/i.test(text)) {
    return `${text}\n\nThe folder download needs tar inside the container. Downloading a single file still works.`;
  }
  if (/\bhead\b.*(not found|no such file|executable file not found)/i.test(text)) {
    return `${text}\n\nThe file preview needs head inside the container. Downloading the file still works.`;
  }
  if (/container .*not found|container is not running|not running/i.test(text)) {
    return `${text}\n\nStart the container before browsing its files.`;
  }
  if (/Unexpected server response: 500/i.test(text)) {
    return `${text}\n\nThe kubelet refused the exec session. The container may have terminated (init containers stop before the pod starts); choose a running app container.`;
  }
  return text;
}
