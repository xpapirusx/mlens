/*
 * Stages node-pty's native addon where electron-builder will package it.
 *
 * node-pty is a native N-API module. Its published `prebuilds/` folder only
 * contains darwin-* and win32-* binaries; on Linux the addon is compiled by
 * node-gyp into `build/Release` during `pnpm install`. electron-builder
 * deliberately drops `node-pty/build` (it holds host-only artefacts), so for a
 * native Linux build we copy the freshly compiled binary into
 * `prebuilds/<platform>-<arch>/` — the directory the `files` patterns keep and
 * the directory node-pty falls back to at runtime.
 *
 * A cross-build (for example linux-arm64 from macOS) cannot be repaired this
 * way: the compiler only ever produces host binaries. `after-pack.cjs` rejects
 * those packages instead of shipping an app whose terminals cannot start.
 */
const fs = require("node:fs");
const path = require("node:path");

const ARCH_NAMES = { 0: "ia32", 1: "x64", 2: "armv7l", 3: "arm64", 4: "universal" };

function archName(arch) {
  return typeof arch === "string" ? arch : (ARCH_NAMES[arch] ?? String(arch));
}

function copyIfPresent(from, to) {
  try {
    fs.copyFileSync(from, to);
    return true;
  } catch {
    return false;
  }
}

module.exports = async function beforePack(context) {
  const targetPlatform = context.electronPlatformName === "mas" ? "darwin" : context.electronPlatformName;
  const targetArch = archName(context.arch);
  if (targetPlatform !== process.platform || targetArch !== process.arch) return;

  const ptyRoot = path.join(context.packager.projectDir, "node_modules", "node-pty");
  const releaseDir = path.join(ptyRoot, "build", "Release");
  const prebuildDir = path.join(ptyRoot, "prebuilds", `${targetPlatform}-${targetArch}`);

  if (!fs.existsSync(path.join(releaseDir, "pty.node"))) return;
  if (fs.existsSync(path.join(prebuildDir, "pty.node"))) return;

  fs.mkdirSync(prebuildDir, { recursive: true });
  const staged = ["pty.node", "spawn-helper"].filter((file) =>
    copyIfPresent(path.join(releaseDir, file), path.join(prebuildDir, file)),
  );
  if (staged.length > 0) {
    console.log(`[before-pack] staged node-pty ${targetPlatform}-${targetArch}: ${staged.join(", ")}`);
  }
};
