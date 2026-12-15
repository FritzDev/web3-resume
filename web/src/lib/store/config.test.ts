import { describe, expect, it } from "vitest";
import { CLAIM_ABUSE_LIMITS, NONCE_TTL_SECONDS, PENDING_TTL_SECONDS } from "./config";
import { claimIpKey } from "./ip";

describe("claim abuse limits", () => {
  it("holds the starting values of docs/PLAN.md §6", () => {
    // The plan's abuse protection, in one config module: 3 claim requests per
    // IP per hour, 1 pending claim per wallet and chain, 100 mints per chain
    // per day — the same cap the contract enforces.
    expect(CLAIM_ABUSE_LIMITS).toEqual({
      perIpPerHour: 3,
      pendingPerWalletAndChain: 1,
      perChainPerDay: 100,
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
