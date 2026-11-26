import { describe, expect, it } from "vitest";
import type { AppSettings } from "@shared/types";
import {
  buildProxyUrl,
  effectiveProxySettings,
  proxyFromPacResult,
} from "../../src/main/proxy";

const settings = (patch: Partial<AppSettings> = {}): AppSettings =>
  ({
    proxyMode: "manual",
    proxyUrl: "proxy.example:3128",
    proxyUsername: "",
    proxyPassword: "",
    allowUntrustedCAs: false,
    clusterProxies: {},
    ...patch,
  }) as AppSettings;

describe("buildProxyUrl", () => {
  it("defaults a bare host:port to http and keeps explicit schemes", () => {
    expect(buildProxyUrl("proxy.example:3128")).toBe("http://proxy.example:3128");
    expect(buildProxyUrl("https://proxy.example:8443")).toBe("https://proxy.example:8443");
    expect(buildProxyUrl("socks5://127.0.0.1:1080")).toBe("socks5://127.0.0.1:1080");
  });

  it("adds URL-encoded Basic credentials", () => {
    expect(buildProxyUrl("proxy.example:3128", "user@corp", "p@ss word")).toBe(
      "http://user%40corp:p%40ss%20word@proxy.example:3128",
    );
  });

  it("returns undefined when empty and explains invalid input", () => {
    expect(buildProxyUrl("")).toBeUndefined();
    expect(() => buildProxyUrl("ftp://proxy.example:21")).toThrow(/Unsupported proxy scheme/);
    expect(() => buildProxyUrl("http://")).toThrow(/Invalid proxy URL/);
  });
});

describe("effectiveProxySettings", () => {
  it("inherits the global settings", () => {
    expect(effectiveProxySettings(settings(), "c1")).toEqual({
      mode: "manual",
      url: "proxy.example:3128",
      username: "",
      password: "",
      allowUntrustedCAs: false,
    });
  });

  it("lets per-cluster fields win, including disabling the global proxy", () => {
    const value = settings({
      clusterProxies: {
        c1: { mode: "none" },
        c2: { mode: "manual", url: "other:8080", username: "u", password: "p", allowUntrustedCAs: true },
      },
    });
    expect(effectiveProxySettings(value, "c1").mode).toBe("none");
    expect(effectiveProxySettings(value, "c2")).toEqual({
      mode: "manual",
      url: "other:8080",
      username: "u",
      password: "p",
      allowUntrustedCAs: true,
    });
  });

  it("falls back to the global allow-untrusted flag", () => {
    const value = settings({ allowUntrustedCAs: true, clusterProxies: { c1: { mode: "system" } } });
    expect(effectiveProxySettings(value, "c1")).toMatchObject({
      mode: "system",
      url: "proxy.example:3128",
      allowUntrustedCAs: true,
    });
  });
});

describe("proxyFromPacResult", () => {
  it("reads PROXY, HTTPS and SOCKS entries", () => {
    expect(proxyFromPacResult("PROXY proxy:3128; DIRECT")).toBe("http://proxy:3128");
    expect(proxyFromPacResult("HTTPS proxy:8443")).toBe("https://proxy:8443");
    expect(proxyFromPacResult("SOCKS5 proxy:1080")).toBe("socks5://proxy:1080");
    expect(proxyFromPacResult("SOCKS proxy:1080")).toBe("socks5://proxy:1080");
  });

  it("returns undefined for DIRECT or empty results", () => {
    expect(proxyFromPacResult("DIRECT")).toBeUndefined();
    expect(proxyFromPacResult("")).toBeUndefined();
    expect(proxyFromPacResult("DIRECT; PROXY p:1")).toBe("http://p:1");
  });
});
