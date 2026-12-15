import { describe, expect, it } from "vitest";
import { clientIpFrom } from "./ip";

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
    ]) {
      expect(clientIpFrom(new Headers({ "x-real-ip": value }), true)).toBeNull();
    }
  });

  it("defaults to the platform detection, which is off in tests and local dev", () => {
    delete process.env.VERCEL;
    expect(clientIpFrom(new Headers({ "x-real-ip": "203.0.113.7" }))).toBeNull();
  });
});
