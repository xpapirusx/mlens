import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizePodPath, podChildPath } from "../../src/shared/pod-path";
import { parsePodFileListing, POD_LIST_SCRIPT } from "../../src/main/kubernetes/pod-files-parse";
import { describePodFilesError, POD_FILES_CANCELLED } from "../../src/main/kubernetes/pod-files";
import { localFileName } from "../../src/main/kubernetes/pod-files-local";

describe("normalizePodPath", () => {
  it("keeps the container root", () => {
    expect(normalizePodPath("")).toBe("/");
    expect(normalizePodPath("/")).toBe("/");
    expect(normalizePodPath("///")).toBe("/");
  });

  it("makes relative paths absolute and collapses dot segments", () => {
    expect(normalizePodPath("var/log")).toBe("/var/log");
    expect(normalizePodPath("/etc//nginx/./conf/../conf")).toBe("/etc/nginx/conf");
  });

  it("never resolves above the container root", () => {
    expect(normalizePodPath("../../etc/passwd")).toBe("/etc/passwd");
    expect(normalizePodPath("/../../../")).toBe("/");
  });

  it("does not trim a trailing space in a file name", () => {
    expect(normalizePodPath("/var/a b ")).toBe("/var/a b ");
  });
});

describe("podChildPath", () => {
  it("joins entries under the root and under a directory", () => {
    expect(podChildPath("/", "etc")).toBe("/etc");
    expect(podChildPath("/var/log", "syslog")).toBe("/var/log/syslog");
  });
});

describe("parsePodFileListing", () => {
  const line = (type: string, dir: string, name: string, meta: string, link = "") =>
    [type, dir, Buffer.from(name).toString("base64"), meta, Buffer.from(link).toString("base64")].join("\t");

  it("parses metadata, symlinks and survives tabs/newlines in names", () => {
    const odd = "a\tb\nc";
    const entries = parsePodFileListing(
      [
        line("f", "0", odd, "42|1700000000|644"),
        line("l", "1", "current", "0|1700000000|777", "/var/lib/app/v2"),
        line("d", "1", "logs", "4096|1700000001|755"),
      ].join("\n"),
    );

    expect(entries.map((entry) => entry.name).sort()).toEqual([odd, "current", "logs"].sort());
    const file = entries.find((entry) => entry.name === odd)!;
    expect(file.type).toBe("file");
    expect(file.size).toBe(42);
    expect(file.mode).toBe("0644");
    expect(file.modifiedAt).toBe(new Date(1700000000 * 1000).toISOString());

    const link = entries.find((entry) => entry.name === "current")!;
    expect(link.type).toBe("symlink");
    expect(link.isDirectory).toBe(true);
    expect(link.linkTarget).toBe("/var/lib/app/v2");
  });

  it("puts directories first, then sorts names numerically", () => {
    const entries = parsePodFileListing(
      [
        line("f", "0", "app10", "1|1700000000|644"),
        line("f", "0", "app2", "1|1700000000|644"),
        line("d", "1", "logs", "1|1700000000|755"),
      ].join("\n"),
    );
    expect(entries.map((entry) => entry.name)).toEqual(["logs", "app2", "app10"]);
  });

  it("ignores empty and malformed lines", () => {
    expect(parsePodFileListing("\n\nnot-a-record\n")).toEqual([]);
  });
});

// The listing script runs inside Linux containers; run it against the host
// shell to exercise the real `for`/`stat`/`base64` round trip.
const canRunSh = process.platform !== "win32";

describe.skipIf(!canRunSh)("POD_LIST_SCRIPT", () => {  it("lists real files, folders and symlinks", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlens-pod-files-test-"));
    try {
      fs.writeFileSync(path.join(dir, "plain.txt"), "hello");
      fs.writeFileSync(path.join(dir, ".hidden"), "x");
      fs.writeFileSync(path.join(dir, "-dash"), "x");
      fs.writeFileSync(path.join(dir, "with space.txt"), "x");
      fs.writeFileSync(path.join(dir, "new\nline"), "x");
      fs.mkdirSync(path.join(dir, "dir with space"));
      fs.symlinkSync("plain.txt", path.join(dir, "link"));
      fs.symlinkSync(path.join(dir, "dir with space"), path.join(dir, "dirlink"));

      const result = spawnSync("sh", ["-c", POD_LIST_SCRIPT, "podfiles", dir], { encoding: "utf8" });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);

      const entries = parsePodFileListing(result.stdout);
      const names = entries.map((entry) => entry.name);
      expect(names).not.toContain(".");
      expect(names).not.toContain("..");
      expect(names).toContain("plain.txt");
      expect(names).toContain(".hidden");
      expect(names).toContain("-dash");
      expect(names).toContain("with space.txt");
      expect(names).toContain("new\nline");
      expect(names).toContain("dir with space");
      expect(names).toContain("link");
      expect(names).toContain("dirlink");

      const plain = entries.find((entry) => entry.name === "plain.txt")!;
      expect(plain.type).toBe("file");
      expect(plain.size).toBe(5);
      expect(plain.mode).toMatch(/^0[0-7]{3,4}$/);

      const folder = entries.find((entry) => entry.name === "dir with space")!;
      expect(folder.isDirectory).toBe(true);

      const link = entries.find((entry) => entry.name === "link")!;
      expect(link.type).toBe("symlink");
      expect(link.isDirectory).toBe(false);
      expect(link.linkTarget).toBe("plain.txt");

      const dirlink = entries.find((entry) => entry.name === "dirlink")!;
      expect(dirlink.type).toBe("symlink");
      expect(dirlink.isDirectory).toBe(true);

      // Folders come first, then a name sort.
      expect(entries[0]!.isDirectory).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("describePodFilesError", () => {
  it("explains a missing shell (distroless images)", () => {
    expect(
      describePodFilesError('exec: "/bin/sh": stat /bin/sh: no such file or directory', ""),
    ).toMatch(/no usable \/bin\/sh/);
  });

  it("explains a denied pods/exec subresource", () => {
    expect(
      describePodFilesError(
        'pods "web-1" is forbidden: User "x" cannot create resource "pods/exec"',
        "",
      ),
    ).toMatch(/pods\/exec/);
  });

  it("explains a missing tar for folder downloads", () => {
    expect(describePodFilesError("", "sh: tar: not found")).toMatch(/tar inside the container/);
  });

  it("keeps a user cancellation quiet", () => {
    expect(describePodFilesError(POD_FILES_CANCELLED, "")).toBe(POD_FILES_CANCELLED);
  });

  it("explains a kubelet 500 from a terminated container", () => {
    expect(describePodFilesError("Unexpected server response: 500", "")).toMatch(
      /kubelet refused the exec session/,
    );
  });

  it("explains a missing head for the read-only preview", () => {
    expect(describePodFilesError("", "head: not found")).toMatch(/preview needs head/);
  });

  it("passes an unrelated message through", () => {
    expect(describePodFilesError("Cannot open /nope", "")).toBe("Cannot open /nope");
  });
});

describe("local download names", () => {
  it("sanitizes characters that are invalid on Windows", () => {
    expect(localFileName("a/b:c*?", false)).toBe("a_b_c__");
    expect(localFileName("..", false)).toBe("..");
    expect(localFileName("   ", false)).toBe("download");
  });

  it("adds .tar.gz for folders and keeps file names", () => {
    expect(localFileName("logs", true)).toBe("logs.tar.gz");
    expect(localFileName("nginx.conf", false)).toBe("nginx.conf");
  });
});
