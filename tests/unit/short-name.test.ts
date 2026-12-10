import { describe, expect, it } from "vitest";
import { clusterInitials, clusterShortName } from "../../src/renderer/lib/short-name";

describe("cluster initials", () => {
  it("uses the dash groups for the short name", () => {
    expect(clusterShortName("msk-aaa-preprod-common")).toBe("MAP");
    expect(clusterShortName("production")).toBe("PR");
    expect(clusterShortName("")).toBe("??");
  });

  it("fits the initials to the avatar size", () => {
    // 24px catalog tile and 32px sidebar tile show the full three letters.
    expect(clusterInitials("msk-aaa-preprod-common", 24)).toBe("MAP");
    expect(clusterInitials("msk-aaa-preprod-common", 32)).toBe("MAP");
    expect(clusterInitials("msk-aaa-preprod-common", 40)).toBe("MAP");
    expect(clusterInitials("msk-aaa-preprod-common", 20)).toBe("MA");
    expect(clusterInitials("msk-aaa-preprod-common", 16)).toBe("M");
    expect(clusterInitials("production", 24)).toBe("PR");
  });
});
