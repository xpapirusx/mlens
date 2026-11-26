import { describe, expect, it } from "vitest";
import { daysUntil, parseCertificate } from "../../src/renderer/lib/certificate";

/**
 * Self-signed RSA certificate generated once with OpenSSL:
 *
 *   openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
 *     -subj "/CN=mlens-test/O=mLens" \
 *     -addext "subjectAltName=DNS:example.test,IP:127.0.0.1,email:test@example.test"
 *
 * Expected values below come from `openssl x509 -noout -subject -issuer
 * -dates -serial -text`, not from this parser.
 */
const CERTIFICATE_PEM = `-----BEGIN CERTIFICATE-----
MIIDXzCCAkegAwIBAgIUURaOknp4hKP38lwqDnjVAhX5bEEwDQYJKoZIhvcNAQEL
BQAwJTETMBEGA1UEAwwKbWxlbnMtdGVzdDEOMAwGA1UECgwFbUxlbnMwHhcNMjYx
MTI2MTQxMDE5WhcNMzYxMTIzMTQxMDE5WjAlMRMwEQYDVQQDDAptbGVucy10ZXN0
MQ4wDAYDVQQKDAVtTGVuczCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEB
ALHuGKt8yf/rgoNMkcZxSzULL5/TXBRTjBQUVBwDCIKKd50Af5zHuxyFGaAjT1BX
K8xCvMO5u1104qfESiIUcX9rak/qw2orYAf/BKJsK0SxkcuiUu24p5jgEWBMMqI8
Lpsa7xvChLaQkqxWrj3uhKsq8VChXz5Tdu9s/B3Z7lB5ySXL/8e9u2d7kVaYSkXT
aBvPHmkZAQa3Jrj5ANXu02Hs6qFIPYyap1rVSQlDXY/Ouq+ClJMJxp5XdT7YxjYi
z+QRekKytNLUSaTRnLClZb9fZNuip9bBvYL5NgUAS6tsd9aaFANUtWTaNnr/eJEj
x4MP5nrxm+aDRMHBSmpwQTUCAwEAAaOBhjCBgzAdBgNVHQ4EFgQUPkXUZ2UHlmj7
93ayFit4HfV8FkUwHwYDVR0jBBgwFoAUPkXUZ2UHlmj793ayFit4HfV8FkUwDwYD
VR0TAQH/BAUwAwEB/zAwBgNVHREEKTAnggxleGFtcGxlLnRlc3SHBH8AAAGBEXRl
c3RAZXhhbXBsZS50ZXN0MA0GCSqGSIb3DQEBCwUAA4IBAQB5X3BycgouGrhSnYLU
jpf/TH+bzaySy4xkMTq8f7ickUd4Wzjv6yy9KyA41WevPve+ZECf7PSoF0FgzUoX
J9sNJ5ICTD3qhMdSFV95bHw3RcM34repO9FqxdNQp9VqRlZd87343zCy3zg8j7cs
cELGaAYvCgvTfvP9r9BnM5RkwstoSm3JdpJxviApidSTtJz+Nm3nn4cErzIsa8er
kHWe7kVcooAe9qg9GIc/ioB7dmtS85NzQi2CvnQCOCh2tsqcsto/ImpBT4fovyMV
EToU6jWhBgyfcbWS2e7ZD1oXmgw65FIWjIT/3yKgE3DuCAimuGux60ua2ig9o04p
z5Q3
-----END CERTIFICATE-----`;

describe("parseCertificate", () => {
  it("reads CN, validity, serial, key type and SANs from a real certificate", () => {
    const info = parseCertificate(CERTIFICATE_PEM);
    expect(info).not.toBeNull();
    expect(info).toMatchObject({
      subjectCn: "mlens-test",
      issuerCn: "mlens-test",
      serialNumber: "51168E927A7884A3F7F25C2A0E78D50215F96C41",
      keyType: "RSA",
    });
    expect(info?.notBefore?.toISOString()).toBe("2026-11-26T14:10:19.000Z");
    expect(info?.notAfter?.toISOString()).toBe("2036-11-23T14:10:19.000Z");
    expect(info?.sans).toEqual(["example.test", "127.0.0.1", "test@example.test"]);
  });

  it("accepts the base64 body of the PEM without the markers", () => {
    const body = CERTIFICATE_PEM.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
    expect(parseCertificate(body)?.subjectCn).toBe("mlens-test");
  });

  it("accepts base64-encoded PEM text, as found in kubeconfigs", () => {
    const encoded = btoa(CERTIFICATE_PEM);
    expect(parseCertificate(encoded)?.notAfter?.toISOString()).toBe("2036-11-23T14:10:19.000Z");
  });

  it("fails closed for invalid input instead of inventing dates", () => {
    expect(parseCertificate("")).toBeNull();
    expect(parseCertificate("%%% not base64 %%%")).toBeNull();
    expect(parseCertificate(btoa("this is not a certificate"))).toBeNull();
    expect(parseCertificate("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----")).toBeNull();
  });
});

describe("daysUntil", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");

  it("counts whole days to the target and goes negative after expiry", () => {
    expect(daysUntil(new Date("2026-01-11T00:00:00Z"), now)).toBe(10);
    expect(daysUntil(new Date("2025-12-31T00:00:00Z"), now)).toBe(-1);
  });

  it("returns null without a date", () => {
    expect(daysUntil(undefined, now)).toBeNull();
  });
});
