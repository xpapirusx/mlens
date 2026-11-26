#!/usr/bin/env node
/** Convert Playwright/Vitest JUnit files to Sonar's generic test-execution XML. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = path.join(ROOT, "test-results", "sonar-test-execution.xml");

function escapeAttr(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function parseSuites(file) {
  if (!fs.existsSync(file)) return [];
  const xml = fs.readFileSync(file, "utf8");
  const suites = [];
  for (const suite of xml.matchAll(/<testsuite\b([^>]*)>([\s\S]*?)<\/testsuite>/g)) {
    const attrs = suite[1];
    const name = /name="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const testcases = [];
    for (const testcase of suite[2].matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
      const caseAttrs = testcase[1];
      const caseName = /name="([^"]*)"/.exec(caseAttrs)?.[1] ?? "";
      const classname = /classname="([^"]*)"/.exec(caseAttrs)?.[1] ?? "";
      const time = Number(/time="([^"]*)"/.exec(caseAttrs)?.[1] ?? 0);
      if (!caseName) continue;
      testcases.push({
        name: caseName,
        duration: Math.round(time * 1000),
        className: classname,
      });
    }
    if (testcases.length > 0) suites.push({ name, testcases });
  }
  return suites;
}

function fileForSuite(suite) {
  if (suite.name.includes("tests/unit/")) return suite.name;
  if (suite.name.endsWith(".spec.ts")) {
    const className = suite.testcases.find((entry) => entry.className.includes(".spec.ts"))?.className ?? suite.name;
    return className.startsWith("tests/") ? className : `tests/e2e/${className}`;
  }
  const classname = suite.testcases[0]?.className ?? "";
  return classname || suite.name;
}

const files = [
  path.join(ROOT, "test-results", "junit.xml"),
  path.join(ROOT, "coverage", "unit", "junit.xml"),
];
const suites = files.flatMap(parseSuites);
if (suites.length === 0) {
  console.warn("No JUnit reports found; skipping Sonar test execution report.");
  process.exit(0);
}

const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<testExecutions version="1">'];
for (const suite of suites) {
  const file = fileForSuite(suite);
  lines.push(`  <file path="${escapeAttr(file)}">`);
  for (const testcase of suite.testcases) {
    lines.push(
      `    <testCase name="${escapeAttr(testcase.name)}" duration="${testcase.duration}"/>`,
    );
  }
  lines.push("  </file>");
}
lines.push("</testExecutions>");
fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
fs.writeFileSync(OUTPUT, `${lines.join("\n")}\n`, "utf8");
console.log(`Sonar test execution: ${path.relative(ROOT, OUTPUT)}`);
