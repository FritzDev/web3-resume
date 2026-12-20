import { describe, expect, it } from "vitest";
import {
  CLAIM_ABUSE_LIMITS,
  CONTACT_ABUSE_LIMITS,
  NONCE_TTL_SECONDS,
  PENDING_TTL_SECONDS,
} from "./config";
import { claimIpKey, contactIpKey, nonceIpKey } from "./ip";

describe("claim abuse limits", () => {
  it("holds the starting values of docs/PLAN.md §6", () => {
    // The plan's abuse protection, in one config module: 3 claim requests per
    // IP per hour, 1 pending claim per wallet and chain, 100 mints per chain
    // per day — the same cap the contract enforces.
    expect(CLAIM_ABUSE_LIMITS).toEqual({
      perIpPerHour: 3,
      pendingPerWalletAndChain: 1,
      perChainPerDay: 100,
      // Beyond the plan: nonce requests, bounded so Turnstile is not hammered.
      noncePerIpPerHour: 10,
      // Status polls: a claim is polled every few seconds until it settles.
      statusPerIpPerHour: 300,
    });
  });

  it("sets workable lifetimes for the nonce and the pending lock", () => {
    // The nonce outlives a slow signer; the lock does not outlive a crash by
    // more than a few minutes.
    expect(NONCE_TTL_SECONDS).toBeGreaterThan(0);
    expect(PENDING_TTL_SECONDS).toBeGreaterThan(0);
    expect(PENDING_TTL_SECONDS).toBeLessThanOrEqual(NONCE_TTL_SECONDS);
  });
});

describe("claimIpKey", () => {
  it("names an IP's claim quota", () => {
    expect(claimIpKey("203.0.113.7")).toBe("claim-ip:203.0.113.7");
  });

  it("buckets a visitor without a platform-set IP together", () => {
    // Without a trustworthy IP every visitor shares one bucket: safer than a
    // per-visitor bucket the visitor picked themselves.
    expect(claimIpKey(null)).toBe("claim-ip:unknown");
  });
});

describe("nonceIpKey", () => {
  it("keeps the nonce quota apart from the claim quota of the same network", () => {
    expect(nonceIpKey("203.0.113.7")).toBe("nonce-ip:203.0.113.7");
    expect(nonceIpKey("203.0.113.7")).not.toBe(claimIpKey("203.0.113.7"));
  });

  it("buckets IPv6 per /64 and a missing IP together, like the claim key", () => {
    expect(nonceIpKey("2001:db8:1234:5678:9abc:def0:1234:5678")).toBe(
      nonceIpKey("2001:db8:1234:5678::1"),
    );
    expect(nonceIpKey(null)).toBe("nonce-ip:unknown");
  });
});

describe("contact abuse limits", () => {
  it("allows a handful of messages per IP per hour", () => {
    expect(CONTACT_ABUSE_LIMITS).toEqual({ perIpPerHour: 5 });
  });
});

describe("contactIpKey", () => {
  it("names an IP's contact quota, apart from the claim one", () => {
    expect(contactIpKey("203.0.113.7")).toBe("contact-ip:203.0.113.7");
    expect(contactIpKey("203.0.113.7")).not.toBe(claimIpKey("203.0.113.7"));
  });

  it("buckets an IPv6 /64 together and a visitor without an IP in `unknown`", () => {
    expect(contactIpKey("2001:db8:1234:5678:9abc:def0:1234:5678")).toBe(
      contactIpKey("2001:db8:1234:5678::1"),
    );
    expect(contactIpKey(null)).toBe("contact-ip:unknown");
  });
});
