import { describe, expect, it } from "vitest";
import { bestFuzzyMatch, fuzzyMatch } from "../../src/renderer/lib/fuzzy";

describe("fuzzyMatch", () => {
  it("prefers a literal substring and scores a word start higher", () => {
    const start = fuzzyMatch("msk-prod-1", "prod");
    const middle = fuzzyMatch("mskprod-1", "prod");
    expect(start).not.toBeNull();
    expect(middle).not.toBeNull();
    expect(start!.score).toBeGreaterThan(middle!.score);
  });

  it("matches an ordered subsequence", () => {
    expect(fuzzyMatch("msk-prod-1 eu-west", "mskprod")).not.toBeNull();
    expect(fuzzyMatch("msk-prod-1", "mspd")).not.toBeNull();
  });

  it("ignores whitespace in the query", () => {
    expect(fuzzyMatch("msk-prod-1", "msk prod")).not.toBeNull();
  });

  it("is case-insensitive", () => {
    expect(fuzzyMatch("MSK-Prod-1", "mskPROD")).not.toBeNull();
  });

  it("rejects out-of-order characters and missing matches", () => {
    expect(fuzzyMatch("msk-prod-1", "prodmsk")).toBeNull();
    expect(fuzzyMatch("msk-prod-1", "xyz")).toBeNull();
  });

  it("treats an empty query as a neutral match", () => {
    expect(fuzzyMatch("anything", "")).toEqual({ score: 0, indices: [] });
  });
});

describe("bestFuzzyMatch", () => {
  it("keeps the best field score", () => {
    const match = bestFuzzyMatch(["Connect cluster: dev", "msk-prod-1 eu-west", "eu-west"], "mskprod");
    expect(match).not.toBeNull();
    expect(match!.score).toBeGreaterThan(0);
  });

  it("returns null when no field matches", () => {
    expect(bestFuzzyMatch(["dev", "msk-prod-1"], "xyz")).toBeNull();
  });
});
