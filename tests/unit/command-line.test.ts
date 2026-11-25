import { describe, expect, it } from "vitest";
import { splitCommandLine, podCommandArgv } from "../../src/renderer/lib/command-line";

describe("splitCommandLine", () => {
  it("parses the default shell probe with quotes", () => {
    expect(splitCommandLine(`sh -c "clear; (bash || ash || sh)"`)).toEqual([
      "sh",
      "-c",
      "clear; (bash || ash || sh)",
    ]);
  });

  it("handles escaped quotes and empty quoted arguments", () => {
    expect(splitCommandLine(`echo "a \\"quoted\\" value" ''`)).toEqual([
      "echo",
      'a "quoted" value',
      "",
    ]);
  });

  it("returns an empty argv for blank input", () => {
    expect(splitCommandLine("   ")).toEqual([]);
  });

  it("uses the default probe when the field is empty", () => {
    expect(podCommandArgv("")[0]).toBe("sh");
    expect(podCommandArgv(undefined)).toEqual(["sh", "-c", "clear; (bash || ash || sh)"]);
  });
});
