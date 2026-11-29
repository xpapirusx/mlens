/*
 * Packaging guard for node-pty's native addon.
 *
 * node-pty loads `build/Release/pty.node` first and then
 * `prebuilds/<platform>-<arch>/pty.node`. Both are host artefacts: `pnpm
 * install` either unpacks the prebuilt binary for the machine it runs on or
 * compiles one with node-gyp. Cross-building a package for another OS (the
 * common "make a .deb on macOS" attempt) therefore produces an app that starts
 * but whose every terminal tab fails to open a shell. Fail the build with an
 * explanation instead of shipping that.
 *
 * The hook also restores the executable bit on spawn-helper, the same fix
 * scripts/postinstall.cjs applies to the working tree (AGENTS.md pitfall 3).
 */
const fs = require("node:fs");
const path = require("node:path");

const ARCH_NAMES = { 0: "ia32", 1: "x64", 2: "armv7l", 3: "arm64", 4: "universal" };
const ELF_MACHINES = { 0x03: "ia32", 0x28: "armv7l", 0x3e: "x64", 0xb7: "arm64" };
const MACH_CPUS = { 0x00000007: "ia32", 0x01000007: "x64", 0x0000000c: "armv7l", 0x0100000c: "arm64" };
const PE_MACHINES = { 0x014c: "ia32", 0x01c4: "armv7l", 0x8664: "x64", 0xaa64: "arm64" };

function archName(arch) {
  return typeof arch === "string" ? arch : (ARCH_NAMES[arch] ?? String(arch));
}

function targetOf(context) {
  return {
    platform: context.electronPlatformName === "mas" ? "darwin" : context.electronPlatformName,
    arch: archName(context.arch),
  };
}

/** Platform/arch pairs a Mach-O or ELF (or PE) file can run on. */
function binaryTargets(file) {
  const buffer = fs.readFileSync(file);
  if (buffer.length < 20) return [];

  if (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    const machine = buffer[5] === 1 ? buffer.readUInt16LE(18) : buffer.readUInt16BE(18);
    return [{ platform: "linux", arch: ELF_MACHINES[machine] ?? `elf-${machine}` }];
  }

  const bigMagic = buffer.readUInt32BE(0);
  if (bigMagic === 0xcafebabe) {
    // Universal Mach-O: a table of slices follows the header.
    const count = Math.min(buffer.readUInt32BE(4), 16);
    const slices = [];
    for (let index = 0; index < count; index += 1) {
      const offset = 8 + index * 20;
      if (offset + 4 > buffer.length) break;
      const cpu = buffer.readUInt32BE(offset);
      slices.push({ platform: "darwin", arch: MACH_CPUS[cpu] ?? `mach-${cpu}` });
    }
    return slices;
  }

  const littleMagic = buffer.readUInt32LE(0);
  if (littleMagic === 0xfeedfacf || littleMagic === 0xfeedface) {
    const cpu = buffer.readUInt32LE(4);
    return [{ platform: "darwin", arch: MACH_CPUS[cpu] ?? `mach-${cpu}` }];
  }
  if (bigMagic === 0xfeedfacf || bigMagic === 0xfeedface) {
    const cpu = buffer.readUInt32BE(4);
    return [{ platform: "darwin", arch: MACH_CPUS[cpu] ?? `mach-${cpu}` }];
  }

  // PE (Windows): the COFF header sits at the offset stored in the DOS header's
  // e_lfanew field; its Machine field names the CPU, and node-pty ships a
  // separate pty.node for win32-x64 and win32-arm64.
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) {
    const peOffset = buffer.length >= 0x40 ? buffer.readUInt32LE(0x3c) : 0;
    if (peOffset === 0 || peOffset + 6 > buffer.length) return [{ platform: "win32", arch: "pe" }];
    const machine = buffer.readUInt16LE(peOffset + 4);
    return [{ platform: "win32", arch: PE_MACHINES[machine] ?? `pe-${machine.toString(16)}` }];
  }
  return [];
}

function describe(targets) {
  if (targets.length === 0) return "no native module files at all";
  return targets.map((target) => `${target.platform}-${target.arch}`).join(", ");
}

module.exports = async function afterPack(context) {
  const target = targetOf(context);
  const resources = context.packager.getResourcesDir(context.appOutDir);
  const ptyRoot = path.join(resources, "app.asar.unpacked", "node_modules", "node-pty");

  if (!fs.existsSync(ptyRoot)) {
    throw new Error(
      `node-pty is missing from ${context.appOutDir}. Local terminals need it, so the package is not usable. ` +
        "Run `pnpm install` and build again.",
    );
  }

  const candidates = [
    path.join(ptyRoot, "build", "Release", "pty.node"),
    path.join(ptyRoot, "prebuilds", `${target.platform}-${target.arch}`, "pty.node"),
  ];

  const found = [];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    for (const binary of binaryTargets(file)) found.push({ file, ...binary });
  }

  const usable = found.filter(
    (binary) =>
      binary.platform === target.platform && (target.arch === "universal" || binary.arch === target.arch),
  );

  if (usable.length === 0) {
    throw new Error(
      `node-pty has no native module for ${target.platform}-${target.arch} in this package.\n` +
        `Found: ${describe(found)} (host: ${process.platform}-${process.arch}).\n` +
        "node-pty is compiled for the machine that runs `pnpm install`, so a package for another OS or " +
        "CPU architecture cannot be produced from here. Build Linux artifacts on Linux, for example:\n\n" +
        "  docker run --rm -v \"$PWD\":/project -w /project electronuserland/builder:22 \\\n" +
        "    bash -c \"corepack enable && pnpm install --frozen-lockfile && pnpm dist:linux\"\n\n" +
        "See README → Build.",
    );
  }

  for (const dir of ["build/Release", `prebuilds/${target.platform}-${target.arch}`]) {
    try {
      fs.chmodSync(path.join(ptyRoot, dir, "spawn-helper"), 0o755);
    } catch {
      // no spawn-helper on this platform
    }
  }
};
