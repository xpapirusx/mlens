import { describe, expect, it } from "vitest";
import {
  highlightLogSearch,
  parseLogLine,
  parseZapConsole,
  splitLogQuery,
  tokenizeLogfmt,
} from "../../src/renderer/features/resource-details/logs/log-format";
import {
  associateContinuations,
  detectLevel,
  groupContinuations,
} from "../../src/renderer/features/resource-details/logs/log-level";

describe("parseLogLine", () => {
  it("splits the kubelet timestamp", () => {
    expect(parseLogLine("2026-09-08T12:55:47Z INFO setup starting manager")).toEqual({
      timestamp: "2026-09-08T12:55:47Z",
      content: "INFO setup starting manager",
    });
  });

  it("accepts a tab after the timestamp", () => {
    expect(parseLogLine("2026-09-08T12:55:47.123456789Z\tINFO\tsetup\tstarting manager")).toEqual({
      timestamp: "2026-09-08T12:55:47.123456789Z",
      content: "INFO\tsetup\tstarting manager",
    });
  });

  it("keeps lines without a timestamp intact", () => {
    expect(parseLogLine("\t/go/pkg/mod/runtime.go:221")).toEqual({
      timestamp: "",
      content: "\t/go/pkg/mod/runtime.go:221",
    });
  });
});

describe("parseZapConsole", () => {
  it("parses logger and message", () => {
    expect(parseZapConsole("INFO\tsetup\tstarting manager")).toEqual({
      level: "INFO",
      logger: "setup",
      message: "starting manager",
      fields: null,
    });
  });

  it("parses a trailing JSON field object", () => {
    expect(
      parseZapConsole(
        'ERROR\tcontroller-runtime.cache.UnhandledError\tFailed to watch\t{"type": "*v1beta1.Machine", "error": "dial tcp: operation not permitted"}',
      ),
    ).toEqual({
      level: "ERROR",
      logger: "controller-runtime.cache.UnhandledError",
      message: "Failed to watch",
      fields: { type: "*v1beta1.Machine", error: "dial tcp: operation not permitted" },
    });
  });

  it("treats a line without a logger name as level + message", () => {
    expect(parseZapConsole('INFO\thealth check ok\t{"request.path": "/healthz"}')).toEqual({
      level: "INFO",
      logger: "",
      message: "health check ok",
      fields: { "request.path": "/healthz" },
    });
  });

  it("does not treat JSON as fields when no message precedes it", () => {
    expect(parseZapConsole('INFO\t{"a": 1}')).toEqual({
      level: "INFO",
      logger: "",
      message: '{"a": 1}',
      fields: null,
    });
  });

  it("ignores logfmt and plain lines", () => {
    expect(parseZapConsole('level=info msg="starting manager"')).toBeNull();
    expect(parseZapConsole("starting manager")).toBeNull();
    expect(parseZapConsole("\t/go/pkg/mod/runtime.go:221")).toBeNull();
  });
});

describe("zap console level", () => {
  it("reads the header level", () => {
    expect(
      detectLevel('ERROR\tcontroller-runtime.cache\tFailed to watch\t{"error": "unexpected EOF"}'),
    ).toEqual({ level: "error", source: "header" });
  });
});

describe("Go stack traces", () => {
  const line = (content: string, level: "error" | "info" | "unknown", levelSource: "header" | "none") => ({
    content,
    level,
    levelSource,
    container: "manager",
  });
  const entries = [
    line('ERROR\tcontroller-runtime.cache.UnhandledError\tFailed to watch\t{"type": "*v1beta1.Machine"}', "error", "header"),
    line("", "unknown", "none"),
    line("k8s.io/apimachinery/pkg/util/runtime.logError", "unknown", "none"),
    line("", "unknown", "none"),
    line("\t/go/pkg/mod/k8s.io/apimachinery@v0.34.0/pkg/util/runtime/runtime.go:221", "unknown", "none"),
    line("", "unknown", "none"),
    line("k8s.io/apimachinery/pkg/util/runtime.handleError", "unknown", "none"),
    line("", "unknown", "none"),
    line("\t/go/pkg/mod/k8s.io/apimachinery@v0.34.0/pkg/util/runtime/runtime.go:212", "unknown", "none"),
    line('INFO\thealth check ok\t{"request.path": "/healthz"}', "info", "header"),
  ];

  it("attaches blank lines and unindented frames to the record", () => {
    const { headOf } = associateContinuations(entries);
    expect(headOf).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 9]);
  });

  it("keeps the trace level and hides blank separators when grouped", () => {
    const { headOf, effectiveLevel } = associateContinuations(entries);
    const headIdById = new Map<number, number>();
    entries.forEach((_, index) => {
      if (headOf[index] !== index) headIdById.set(index, headOf[index]);
    });
    expect(effectiveLevel.slice(0, 9).every((level) => level === "error")).toBe(true);

    const visible = entries.map((entry, id) => ({ ...entry, id }));
    const groups = groupContinuations(visible, headIdById);
    expect(groups).toHaveLength(2);
    expect(groups[0].head.id).toBe(0);
    expect(groups[0].continuations.map((entry) => entry.id)).toEqual([2, 4, 6, 8]);
    expect(groups[1].head.id).toBe(9);
  });
});

describe("tokenizeLogfmt", () => {
  it("keeps the original layout and types the values", () => {
    const line = 'ts=2024-01-01 level=info msg="hello world" n=3 ok=true none=null';
    const tokens = tokenizeLogfmt(line);
    // Concatenating the tokens reproduces the raw line exactly.
    expect(tokens.map((token) => token.value).join("")).toBe(line);
    expect(tokens.filter((token) => token.type === "key").map((token) => token.value)).toEqual([
      "ts",
      "level",
      "msg",
      "n",
      "ok",
      "none",
    ]);
    expect(tokens.find((token) => token.value === "3")?.type).toBe("number");
    expect(tokens.find((token) => token.value === "true")?.type).toBe("boolean");
    expect(tokens.find((token) => token.value === "null")?.type).toBe("null");
    expect(tokens.find((token) => token.value === '"hello world"')?.type).toBe("string");
  });
});

describe("splitLogQuery", () => {
  it("separates include terms, -exclusions and quoted phrases", () => {
    expect(splitLogQuery('info -health "dial tcp"')).toEqual({
      includes: ["info", "dial tcp"],
      excludes: ["health"],
    });
  });

  it("treats a quoted dash as an include term", () => {
    expect(splitLogQuery('"-timeout"')).toEqual({ includes: ["-timeout"], excludes: [] });
  });
});

describe("highlightLogSearch", () => {
  it("marks include terms but never the excluded ones", () => {
    const search = {
      query: "error -timeout",
      isRegex: false,
      isCaseSensitive: false,
      terms: ["error"],
    };
    const html = highlightLogSearch("error: timeout while reading", search);
    expect(html).toContain('<mark class="log-highlight">error</mark>');
    expect(html).not.toContain('<mark class="log-highlight">timeout</mark>');
  });
});
