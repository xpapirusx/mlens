#!/usr/bin/env node
/**
 * Sonar-friendly coverage for the Electron main process.
 *
 * P0/P1 launch a real Electron process; `NODE_V8_COVERAGE` is inherited by that
 * child. We collect its V8 ranges and map the bundled `out/main/index.js` back
 * through the generated source map into `src/**` lines, then write LCOV for
 * Sonar (`coverage/lcov.info`).
 *
 * Renderer coverage is intentionally not claimed here: Chromium's renderer is
 * not a Node process. Adding CDP precise coverage for the renderer is listed in
 * tests/TEST_BACKLOG.md.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_MAIN = path.join(ROOT, "out", "main");
const RAW = path.join(ROOT, "tests", ".tmp", "v8-coverage");
const COVERAGE = path.join(ROOT, "coverage");
const PLAYWRIGHT = path.join(
  ROOT,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "playwright.cmd" : "playwright",
);

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: ROOT,
      env,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.once("error", reject);
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`))));
  });
}

function readSourceMap() {
  const mapPath = path.join(OUT_MAIN, "index.js.map");
  if (!fs.existsSync(mapPath)) {
    throw new Error(
      `Missing ${path.relative(ROOT, mapPath)}. Run "pnpm build" before coverage (the electron-vite build emits source maps).`,
    );
  }
  return JSON.parse(fs.readFileSync(mapPath, "utf8"));
}

function lineStarts(text) {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) starts.push(index + 1);
  }
  return starts;
}

function lineAt(starts, offset) {
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (starts[middle] <= offset) low = middle + 1;
    else high = middle - 1;
  }
  return Math.max(0, high);
}

function sourceFiles(sourceMap) {
  return sourceMap.sources
    .map((source, index) => {
      const sourceRoot = sourceMap.sourceRoot ?? "";
      const resolved = path.resolve(OUT_MAIN, sourceRoot, source);
      const relative = path.relative(ROOT, resolved);
      return { index, source, relative, absolute: resolved };
    })
    .filter((entry) => entry.relative.startsWith(`src${path.sep}`) && fs.existsSync(entry.absolute));
}

// Minimal source-map VLQ decoder: only generated-line -> original-line mappings
// are needed for LCOV. Keeping it local avoids another dependency in this repo.
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function decodeVlq(segment, cursor) {
  let result = 0;
  let shift = 0;
  let continuation = true;
  while (continuation) {
    const digit = BASE64.indexOf(segment[cursor.index]);
    if (digit < 0) throw new Error(`Invalid source map VLQ character: ${segment[cursor.index]}`);
    cursor.index += 1;
    continuation = (digit & 32) !== 0;
    result += (digit & 31) << shift;
    shift += 5;
  }
  const negative = (result & 1) === 1;
  result >>= 1;
  return negative ? -result : result;
}

function mappingsByGeneratedLine(sourceMap) {
  const result = new Map();
  let source = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let name = 0;
  sourceMap.mappings.split(";").forEach((line, lineIndex) => {
    let generatedColumn = 0;
    for (const segment of line.split(",")) {
      if (!segment) continue;
      const cursor = { index: 0 };
      generatedColumn += decodeVlq(segment, cursor);
      if (cursor.index >= segment.length) continue;
      source += decodeVlq(segment, cursor);
      originalLine += decodeVlq(segment, cursor);
      originalColumn += decodeVlq(segment, cursor);
      if (cursor.index < segment.length) name += decodeVlq(segment, cursor);
      const list = result.get(lineIndex + 1) ?? [];
      list.push({ source, line: originalLine + 1 });
      result.set(lineIndex + 1, list);
    }
  });
  return result;
}

function mergeRawCoverage() {
  if (!fs.existsSync(RAW)) throw new Error(`No V8 coverage directory at ${path.relative(ROOT, RAW)}`);
  const merged = new Map();
  for (const file of fs.readdirSync(RAW)) {
    if (!file.endsWith(".json")) continue;
    const json = JSON.parse(fs.readFileSync(path.join(RAW, file), "utf8"));
    for (const result of json.result ?? []) {
      if (!result.url.includes("/out/main/index.js")) continue;
      const entry = merged.get(result.url) ?? { functions: [] };
      entry.functions.push(...(result.functions ?? []));
      merged.set(result.url, entry);
    }
  }
  return [...merged.values()];
}

function generatedHits(functions, generatedText) {
  const starts = lineStarts(generatedText);
  const hits = new Map();
  const maxLine = starts.length;
  for (const fn of functions) {
    for (const range of fn.ranges ?? []) {
      if (!range.count || range.endOffset <= range.startOffset) continue;
      const first = lineAt(starts, range.startOffset);
      const last = lineAt(starts, Math.max(range.startOffset, range.endOffset - 1));
      for (let line = first; line <= Math.min(last, maxLine - 1); line += 1) {
        hits.set(line + 1, Math.max(hits.get(line + 1) ?? 0, range.count));
      }
    }
  }
  return hits;
}

async function main() {
  fs.rmSync(RAW, { recursive: true, force: true });
  fs.mkdirSync(RAW, { recursive: true });
  fs.mkdirSync(COVERAGE, { recursive: true });

  await run(PLAYWRIGHT, ["test"], {
    ...process.env,
    NODE_V8_COVERAGE: RAW,
  });

  const coverage = mergeRawCoverage();
  if (coverage.length === 0) {
    throw new Error("No main-process V8 coverage was produced. Did the Electron tests run?");
  }

  const sourceMap = readSourceMap();
  const files = sourceFiles(sourceMap);
  const generatedText = fs.readFileSync(path.join(OUT_MAIN, "index.js"), "utf8");

  // generated line -> original file/line mappings
  const generatedMappings = mappingsByGeneratedLine(sourceMap);
  const mappingByGeneratedLine = new Map();
  for (const [generatedLine, mappings] of generatedMappings) {
    const resolved = [];
    for (const mapping of mappings) {
      const source = files.find((entry) => entry.index === mapping.source);
      if (source) resolved.push({ relative: source.relative, line: mapping.line });
    }
    if (resolved.length > 0) mappingByGeneratedLine.set(generatedLine, resolved);
  }

  const hitsBySource = new Map(files.map((entry) => [entry.relative, new Map()]));
  for (const entry of coverage) {
    const hits = generatedHits(entry.functions, generatedText);
    for (const [generatedLine, count] of hits) {
      for (const target of mappingByGeneratedLine.get(generatedLine) ?? []) {
        const lines = hitsBySource.get(target.relative);
        if (!lines) continue;
        lines.set(target.line, Math.max(lines.get(target.line) ?? 0, count));
      }
    }
  }

  const lcov = [];
  let totalLines = 0;
  let hitLines = 0;
  for (const [relative, lineHits] of [...hitsBySource.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (lineHits.size === 0) continue;
    const absolute = path.join(ROOT, relative);
    const lineCount = fs.readFileSync(absolute, "utf8").split("\n").length;
    lcov.push("TN:");
    lcov.push(`SF:${relative.split(path.sep).join("/")}`);
    let hits = 0;
    for (let line = 1; line <= lineCount; line += 1) {
      const count = lineHits.get(line) ?? 0;
      if (count > 0) hits += 1;
      lcov.push(`DA:${line},${count}`);
    }
    lcov.push(`LF:${lineCount}`);
    lcov.push(`LH:${hits}`);
    lcov.push("end_of_record");
    totalLines += lineCount;
    hitLines += hits;
  }

  const lcovPath = path.join(COVERAGE, "lcov.info");
  fs.writeFileSync(lcovPath, `${lcov.join("\n")}\n`, "utf8");
  const percent = totalLines === 0 ? 0 : (hitLines / totalLines) * 100;
  fs.writeFileSync(
    path.join(COVERAGE, "summary.json"),
    `${JSON.stringify({ totalLines, hitLines, percent: Number(percent.toFixed(2)) }, null, 2)}\n`,
    "utf8",
  );
  fs.rmSync(RAW, { recursive: true, force: true });

  console.log(`Coverage: ${hitLines}/${totalLines} lines (${percent.toFixed(1)}%)`);
  console.log(`LCOV: ${path.relative(ROOT, lcovPath)}`);
  console.log("Scope: Electron main process; renderer coverage is not instrumented yet (see tests/TEST_BACKLOG.md).");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
