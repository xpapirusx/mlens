import { afterEach, describe, expect, it } from "vitest";
import {
  basename,
  formatAge,
  formatBytes,
  formatCpu,
  formatCpuMilli,
  formatDurationSeconds,
  formatMemoryShort,
  formatRelativeTime,
  formatTimestamp,
  parseCpu,
  parseMemory,
  parseQuantityCount,
  setTimeZonePreference,
  titleCase,
  truncateMiddle,
} from "../../src/renderer/lib/format";

const NOW = Date.parse("2026-01-01T12:00:00Z");
const secondsAgo = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();

describe("formatAge", () => {
  it("uses the compact Kubernetes age units", () => {
    expect(formatAge(secondsAgo(0), NOW)).toBe("0s");
    expect(formatAge(secondsAgo(45), NOW)).toBe("45s");
    expect(formatAge(secondsAgo(5 * 60), NOW)).toBe("5m");
    expect(formatAge(secondsAgo(3 * 3600), NOW)).toBe("3h");
    expect(formatAge(secondsAgo(3 * 86_400), NOW)).toBe("3d");
  });

  it("never shows a negative age for a clock-skewed timestamp", () => {
    expect(formatAge(secondsAgo(-30), NOW)).toBe("0s");
  });

  it("shows a dash for missing or unparseable timestamps", () => {
    expect(formatAge(undefined, NOW)).toBe("–");
    expect(formatAge("not-a-date", NOW)).toBe("–");
    expect(formatRelativeTime(undefined, NOW)).toBe("–");
  });

  it("appends the relative suffix", () => {
    expect(formatRelativeTime(secondsAgo(5 * 60), NOW)).toBe("5m ago");
  });
});

describe("formatTimestamp", () => {
  afterEach(() => setTimeZonePreference(undefined));

  it("returns missing and invalid values unchanged or as a dash", () => {
    expect(formatTimestamp(undefined)).toBe("–");
    expect(formatTimestamp("not-a-date")).toBe("not-a-date");
  });

  it("keeps the year and honours the UTC preference", () => {
    setTimeZonePreference("utc");
    expect(formatTimestamp("2026-07-01T00:00:00Z")).toContain("2026");
  });
});

describe("formatBytes", () => {
  it("uses binary units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KiB");
    expect(formatBytes(10 * 1024)).toBe("10 KiB");
    expect(formatBytes(1.5 * 1024 ** 3)).toBe("1.5 GiB");
  });

  it("shows a dash for invalid input", () => {
    expect(formatBytes(undefined)).toBe("–");
    expect(formatBytes(Number.NaN)).toBe("–");
  });
});

describe("parseCpu", () => {
  it("parses CPU quantities as millicores", () => {
    expect(parseCpu("100m")).toBe(100);
    expect(parseCpu("2")).toBe(2000);
    expect(parseCpu("1.5")).toBe(1500);
    expect(parseCpu(0.5)).toBe(500);
  });

  it("understands nano and micro cores", () => {
    expect(parseCpu("500000n")).toBe(0.5);
    expect(parseCpu("100000u")).toBe(100);
    expect(parseCpu("100µ")).toBe(100 / 1000);
  });

  it("rejects missing and malformed values", () => {
    expect(parseCpu(undefined)).toBeUndefined();
    expect(parseCpu("")).toBeUndefined();
    expect(parseCpu("bogus")).toBeUndefined();
  });
});

describe("parseMemory", () => {
  it("parses decimal and binary SI quantities into bytes", () => {
    expect(parseMemory("1")).toBe(1);
    expect(parseMemory("1k")).toBe(1000);
    expect(parseMemory("1M")).toBe(1_000_000);
    expect(parseMemory("2Ki")).toBe(2048);
    expect(parseMemory("512Mi")).toBe(512 * 1024 ** 2);
    expect(parseMemory("1.5Gi")).toBe(1.5 * 1024 ** 3);
  });

  it("parses milli, micro, nano and exponent quantities", () => {
    expect(parseMemory("500m")).toBe(0.5);
    expect(parseMemory("100u")).toBeCloseTo(100e-6, 12);
    expect(parseMemory("100µ")).toBeCloseTo(100e-6, 12);
    expect(parseMemory("5n")).toBeCloseTo(5e-9, 15);
    expect(parseMemory("1e3")).toBe(1000);
    expect(parseMemory("1.5E-3")).toBe(0.0015);
  });

  it("rejects missing and malformed values", () => {
    expect(parseMemory(undefined)).toBeUndefined();
    expect(parseMemory("1Zi")).toBeUndefined();
    expect(parseMemory("1.2.3Mi")).toBeUndefined();
  });
});

describe("compact table formats", () => {
  it("always shows millicores for CPU", () => {
    expect(formatCpuMilli(2200)).toBe("2200m");
    expect(formatCpuMilli(0)).toBe("0m");
    expect(formatCpuMilli(Number.NaN)).toBe("–");
    expect(formatCpuMilli(undefined)).toBe("–");
  });

  it("shortens whole cores", () => {
    expect(formatCpu(500)).toBe("500m");
    expect(formatCpu(1000)).toBe("1");
    expect(formatCpu(1500)).toBe("1.5");
    expect(formatCpu(undefined)).toBe("–");
  });

  it("uses Radar's Gi/Mi memory spelling", () => {
    expect(formatMemoryShort(512 * 1024 ** 2)).toBe("512Mi");
    expect(formatMemoryShort(2.4 * 1024 ** 3)).toBe("2.4Gi");
    expect(formatMemoryShort(0)).toBe("0Mi");
    expect(formatMemoryShort(undefined)).toBe("–");
  });
});

describe("parseQuantityCount", () => {
  it("parses counts such as allocatable pods", () => {
    expect(parseQuantityCount("110")).toBe(110);
    expect(parseQuantityCount("1k")).toBe(1000);
    expect(parseQuantityCount("1Ki")).toBe(1024);
    expect(parseQuantityCount(110)).toBe(110);
  });

  it("rejects empty and malformed counts", () => {
    expect(parseQuantityCount(undefined)).toBeUndefined();
    expect(parseQuantityCount("")).toBeUndefined();
    expect(parseQuantityCount("abc")).toBeUndefined();
  });
});

describe("formatDurationSeconds", () => {
  it("renders seconds, minutes, hours and days", () => {
    expect(formatDurationSeconds(0)).toBe("0s");
    expect(formatDurationSeconds(45)).toBe("45s");
    expect(formatDurationSeconds(90)).toBe("1m 30s");
    expect(formatDurationSeconds(120)).toBe("2m");
    expect(formatDurationSeconds(3661)).toBe("1h 1m");
    expect(formatDurationSeconds(90_000)).toBe("1d 1h");
  });

  it("shows a dash for invalid durations", () => {
    expect(formatDurationSeconds(-1)).toBe("–");
    expect(formatDurationSeconds(Number.NaN)).toBe("–");
  });
});

describe("text helpers", () => {
  it("truncates in the middle without growing the string", () => {
    expect(truncateMiddle("short", 10)).toBe("short");
    const truncated = truncateMiddle("a".repeat(100), 20);
    expect(truncated).toContain("…");
    expect(truncated.length).toBeLessThanOrEqual(20);
  });

  it("takes the last path segment on both separators", () => {
    expect(basename("/home/user/config.yaml")).toBe("config.yaml");
    expect(basename("C:\\Users\\me\\config.yaml")).toBe("config.yaml");
    expect(basename("plain")).toBe("plain");
  });

  it("turns dashed and underscored names into title case", () => {
    expect(titleCase("node-port")).toBe("Node Port");
    expect(titleCase("some_name")).toBe("Some Name");
  });
});
