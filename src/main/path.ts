import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * A GUI-launched macOS app gets launchd's minimal PATH (`/usr/bin:/bin:…`),
 * which does not contain Homebrew or `/usr/local/bin`. kubeconfigs with an
 * `exec` plugin (`kubectl oidc_login get-token …`, aws, gke-gcloud-auth-plugin)
 * spawn that binary through `@kubernetes/client-node`, and the spawn inherits
 * this process' env — so without the fix every such cluster fails with
 * `unknown command "…" for "kubectl"` or `spawn kubectl ENOENT`, while the same
 * kubeconfig works in a terminal.
 *
 * mLens never runs kubectl itself. The effective PATH is rebuilt from four
 * layers every time Settings changes:
 *   1. the user's explicit `settings.customPath` (highest priority);
 *   2. the login shell's PATH, which carries Homebrew shellenv, krew, mise, …;
 *   3. the PATH the app inherited, plus /etc/paths, /etc/paths.d and common
 *      package-manager prefixes (krew, go install, Bun, Cryptex).
 */

const EXTRA_PREFIXES = [
  "/opt/homebrew/bin",
  "/opt/homebrew/sbin",
  "/usr/local/bin",
  "/usr/local/sbin",
  "/opt/local/bin",
  "/System/Cryptexes/App/usr/bin",
  "/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/local/bin",
  "/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/bin",
  "/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/appleinternal/bin",
  "/pkg/env/global/bin",
  // Ubuntu/Debian and common Linux installers. Missing directories are fine;
  // execvp skips them.
  "/usr/sbin",
  "/sbin",
  "/usr/bin",
  "/bin",
  "/usr/games",
  "/usr/local/games",
  "/snap/bin",
  "/opt/kubernetes/bin",
  "/usr/local/go/bin",
  "/usr/lib/google-cloud-sdk/bin",
  "/opt/google-cloud-sdk/bin",
  "/var/lib/flatpak/exports/bin",
  "/usr/lib/wsl/lib",
  "/home/linuxbrew/.linuxbrew/bin",
  "/home/linuxbrew/.linuxbrew/sbin",
  "/nix/var/nix/profiles/default/bin",
  "/run/current-system/sw/bin",
  path.join(os.homedir(), ".local/bin"),
  path.join(os.homedir(), "bin"),
  path.join(os.homedir(), ".krew", "bin"),
  path.join(os.homedir(), "go", "bin"),
  path.join(os.homedir(), ".bun", "bin"),
  path.join(os.homedir(), ".linuxbrew", "bin"),
  path.join(os.homedir(), ".linuxbrew", "sbin"),
  path.join(os.homedir(), "google-cloud-sdk", "bin"),
  path.join(os.homedir(), ".local", "share", "flatpak", "exports", "bin"),
  path.join(os.homedir(), ".asdf", "shims"),
  path.join(os.homedir(), ".local", "share", "mise", "shims"),
  path.join(os.homedir(), ".volta", "bin"),
  path.join(os.homedir(), ".cargo", "bin"),
  path.join(os.homedir(), ".nix-profile", "bin"),
  path.join(os.homedir(), ".npm-global", "bin"),
];

/** Baseline inherited PATH, captured before the first augmentation. */
let basePath: string | null = null;
/** PATH computed from the user's login shell; null until it resolves. */
let loginPath: string | null = null;
/** Explicit user-configured path string. */
let configuredPath = "";
let loginShellStarted = false;

function systemPathEntries(): string[] {
  const entries: string[] = [];
  const read = (file: string) => {
    try {
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        const value = line.trim();
        if (value) entries.push(value);
      }
    } catch {
      // Missing file is normal (Linux, custom setups).
    }
  };
  read("/etc/paths");
  try {
    for (const name of fs.readdirSync("/etc/paths.d")) read(path.join("/etc/paths.d", name));
  } catch {
    // No /etc/paths.d.
  }
  // Ubuntu keeps the default PATH in /etc/environment, not /etc/paths.
  const environment = (() => {
    try {
      return fs.readFileSync("/etc/environment", "utf8");
    } catch {
      return "";
    }
  })();
  for (const line of environment.split("\n")) {
    const match = /^\s*PATH\s*=\s*(.+?)\s*$/.exec(line);
    if (!match) continue;
    const value = match[1].replace(/^["']|["']$/g, "");
    for (const entry of value.split(path.delimiter)) {
      if (entry) entries.push(entry);
    }
  }
  return entries;
}

/** PATH as the user's login shell sees it; null on timeout or failure. */
function loginShellPath(): Promise<string | null> {
  const shell = process.env.SHELL || "/bin/zsh";
  if (!fs.existsSync(shell)) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const child = spawn(shell, ["-l", "-c", 'printf %s "$PATH"'], {
        env: { ...process.env },
        stdio: ["ignore", "pipe", "ignore"],
      });
      let output = "";
      child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString("utf8")));
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // Already gone.
        }
        finish(null);
      }, 3000);
      child.on("error", () => {
        clearTimeout(timer);
        finish(null);
      });
      child.on("close", () => {
        clearTimeout(timer);
        finish(output.trim() || null);
      });
    } catch {
      finish(null);
    }
  });
}

function mergePath(...sources: Array<string | undefined>): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const source of sources) {
    if (!source) continue;
    for (const part of source.split(path.delimiter)) {
      if (!part || seen.has(part)) continue;
      seen.add(part);
      parts.push(part);
    }
  }
  return parts.join(path.delimiter);
}

/** Expand `~` and `$HOME` in a path entry, and strip surrounding quotes. */
function normalizeEntry(raw: string): string {
  let value = raw.trim().replace(/^["']|["']$/g, "");
  if (!value) return "";
  if (value === "~" || value.startsWith("~/") || value.startsWith(`~${path.sep}`)) {
    value = path.join(os.homedir(), value.slice(1));
  }
  return value
    .replace(/\$\{HOME\}/g, os.homedir())
    .replace(/\$HOME/g, os.homedir());
}

/** Accept a pasted PATH line, or one directory per line. */
function normalizeConfiguredPath(raw: string): string {
  const lines = raw.split(/\r?\n/);
  const entries: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // A pasted PATH line uses the platform delimiter; newline-per-entry also works.
    for (const entry of trimmed.split(path.delimiter)) {
      const normalized = normalizeEntry(entry);
      if (normalized) entries.push(normalized);
    }
  }
  return entries.join(path.delimiter);
}

function applyPath(): void {
  process.env.PATH = mergePath(
    normalizeConfiguredPath(configuredPath),
    loginPath ?? "",
    basePath ?? "",
    systemPathEntries().join(path.delimiter),
    EXTRA_PREFIXES.join(path.delimiter),
  );
}

/**
 * Call at startup (after settings are loaded) and after Settings change.
 * The login shell is queried once; later calls rebuild from the cached value,
 * so clearing/changing the explicit PATH is reflected immediately.
 */
export function augmentProcessPath(customPath = ""): void {
  if (basePath === null) basePath = process.env.PATH ?? "";
  configuredPath = customPath;
  applyPath();
  if (loginShellStarted) return;
  loginShellStarted = true;
  void loginShellPath().then((value) => {
    loginPath = value;
    applyPath();
  });
}
