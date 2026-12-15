import { describe, expect, it } from "vitest";
import { claimIpKey, clientIpFrom } from "./ip";

describe("clientIpFrom", () => {
  it("reads the IP Vercel sets, when running on Vercel", () => {
    expect(clientIpFrom(new Headers({ "x-real-ip": "203.0.113.7" }), true)).toBe("203.0.113.7");
    // The Headers interface is case-insensitive, like the platform's.
    expect(clientIpFrom(new Headers({ "X-Real-Ip": "198.51.100.9" }), true)).toBe("198.51.100.9");
  });

  it("reads an IPv6 address Vercel sets", () => {
    for (const ip of [
      "::1",
      "2001:db8::1",
      "2001:db8:1234:5678:9abc:def0:1234:5678",
      "::ffff:192.168.0.1",
    ]) {
      expect(clientIpFrom(new Headers({ "x-real-ip": ip }), true)).toBe(ip);
    }
  });

  it("ignores every header off Vercel, whatever it claims", () => {
    // A visitor can send any header they like; only the platform's own counts.
    expect(clientIpFrom(new Headers({ "x-real-ip": "203.0.113.7" }), false)).toBeNull();
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "203.0.113.7" }), false)).toBeNull();
  });

  it("treats a header it cannot recognize as no IP", () => {
    for (const value of [
      "",
      "  ",
      "not-an-ip",
      "1.2.3",
      "1.2.3.4.5",
      "999.1.1.1",
      "01.2.3.4",
      "1.2.3.4:80",
      "::::",
      "a::b::c",
      "1.2.3.4 5.6.7.8",
      // Not IPv6 either: too many groups, a dotted group before `::`, and
      // an ellipsis that fills more groups than the address has room for.
      "1:2:3:4:5:6:7:8:9",
      "1.2.3.4::1",
      "1::2:3:4:5:6:7:8:9",
    ]) {
      expect(clientIpFrom(new Headers({ "x-real-ip": value }), true)).toBeNull();
    }
  });

  it("defaults to the platform detection, which is off in tests and local dev", () => {
    delete process.env.VERCEL;
    expect(clientIpFrom(new Headers({ "x-real-ip": "203.0.113.7" }))).toBeNull();
  });
});

describe("claimIpKey", () => {
  it("counts an IPv4 address per address", () => {
    expect(claimIpKey("203.0.113.7")).toBe("claim-ip:203.0.113.7");
    expect(claimIpKey("198.51.100.9")).not.toBe(claimIpKey("203.0.113.7"));
  });

  it("shares one bucket for the addresses of one /64", () => {
    const bucket = claimIpKey("2001:db8:1234:5678:9abc:def0:1234:5678");

    expect(bucket).toBe("claim-ip:2001:db8:1234:5678::/64");
    // Any address of the same /64 — compressed, expanded, zeroed — is the
    // same bucket: a visitor who changes source address stays limited.
    expect(claimIpKey("2001:db8:1234:5678::1")).toBe(bucket);
    expect(claimIpKey("2001:0db8:1234:5678:0000:0000:0000:0000")).toBe(bucket);
  });

  it("gives a different /64 its own bucket", () => {
    expect(claimIpKey("2001:db8:1234:5679::1")).not.toBe(claimIpKey("2001:db8:1234:5678::1"));
  });

  it("buckets an IPv4-mapped IPv6 with its IPv4 form", () => {
    expect(claimIpKey("::ffff:203.0.113.7")).toBe(claimIpKey("203.0.113.7"));
  });

  it("buckets a value it does not recognize with the unknown bucket", () => {
    expect(claimIpKey(null)).toBe("claim-ip:unknown");
    for (const value of ["", "not-an-ip", "1:2:3:4:5:6:7:8:9"]) {
      expect(claimIpKey(value)).toBe("claim-ip:unknown");
    }
  });
});
