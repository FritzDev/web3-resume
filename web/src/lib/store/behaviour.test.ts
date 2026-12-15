import type { Redis } from "@upstash/redis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimIpKey } from "./ip";
import { MemoryAbuseStore } from "./memory";
import { FakeRedis } from "./testing";
import type { AbuseStore, MintQuota, PendingClaim } from "./types";
import { UpstashAbuseStore } from "./upstash";

/**
 * The behaviour both implementations must agree on, run against the memory
 * store and against the Upstash store driving a fake Redis client. The fake
 * lets concurrent calls interleave between commands, so these tests would
 * catch a check-then-act split the same way a real Redis would.
 */

/** Dec 15 2026, 12:30 UTC: inside one fixed window and one UTC day. */
const NOW = Date.UTC(2026, 11, 15, 12, 30, 0);
const NEXT_MIDNIGHT = Date.UTC(2026, 11, 16) / 1000;
const WALLET = `0x${"ab".repeat(20)}`;
const OTHER_WALLET = `0x${"cd".repeat(20)}`;

type StoreFactory = () => AbuseStore;

const STORE_FACTORIES: Record<string, StoreFactory> = {
  memory: () => new MemoryAbuseStore(),
  upstash: () => new UpstashAbuseStore(new FakeRedis() as unknown as Redis),
};

describe.each(Object.entries(STORE_FACTORIES))("abuse store (%s)", (_name, makeStore) => {
  let store: AbuseStore;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    store = makeStore();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("issues distinct nonces with their expiry", async () => {
    const first = await store.issueNonce(600);
    const second = await store.issueNonce(600);

    expect(first.nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(second.nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(second.nonce).not.toBe(first.nonce);
    expect(first.expiresAt).toBe(NOW / 1000 + 600);
  });

  it("consumes a nonce exactly once", async () => {
    const { nonce } = await store.issueNonce(600);

    expect(await store.consumeNonce(nonce)).toBe(true);
    expect(await store.consumeNonce(nonce)).toBe(false);
  });

  it("refuses a nonce it never issued, whatever the shape", async () => {
    const neverIssued = [
      "",
      "abc",
      `${"f".repeat(31)}`,
      `${"f".repeat(33)}`,
      "F".repeat(32),
      `${"0".repeat(31)}g`,
      "pov:nonce:123",
      "' OR 1=1--",
      `${"0".repeat(32)}\n`,
    ];

    for (const value of neverIssued) {
      expect(await store.consumeNonce(value)).toBe(false);
    }
  });

  it("consumes a nonce only before it expires", async () => {
    const valid = await store.issueNonce(600);
    vi.setSystemTime((valid.expiresAt - 1) * 1000);
    expect(await store.consumeNonce(valid.nonce)).toBe(true);

    const expired = await store.issueNonce(60);
    vi.setSystemTime((expired.expiresAt + 1) * 1000);
    expect(await store.consumeNonce(expired.nonce)).toBe(false);
  });

  it("keeps a nonce single-use under concurrent calls", async () => {
    const { nonce } = await store.issueNonce(600);

    const results = await Promise.all(Array.from({ length: 8 }, () => store.consumeNonce(nonce)));

    expect(results.filter((consumed) => consumed)).toHaveLength(1);
  });

  it("counts a fixed window and refuses past its limit", async () => {
    const key = claimIpKey("203.0.113.7");
    const resetAt = Date.UTC(2026, 11, 15, 13) / 1000;

    expect(await store.consumeQuota(key, 3, 3600)).toEqual({
      allowed: true,
      remaining: 2,
      resetAt,
    });
    expect(await store.consumeQuota(key, 3, 3600)).toEqual({
      allowed: true,
      remaining: 1,
      resetAt,
    });
    expect(await store.consumeQuota(key, 3, 3600)).toEqual({
      allowed: true,
      remaining: 0,
      resetAt,
    });
    expect(await store.consumeQuota(key, 3, 3600)).toEqual({
      allowed: false,
      remaining: 0,
      resetAt,
    });
  });

  it("resets the window when it rolls over", async () => {
    const key = claimIpKey("203.0.113.7");
    for (let attempt = 0; attempt < 3; attempt++) {
      await store.consumeQuota(key, 3, 3600);
    }
    expect((await store.consumeQuota(key, 3, 3600)).allowed).toBe(false);

    vi.setSystemTime(Date.UTC(2026, 11, 15, 13, 0, 1));
    expect(await store.consumeQuota(key, 3, 3600)).toEqual({
      allowed: true,
      remaining: 2,
      resetAt: Date.UTC(2026, 11, 15, 14) / 1000,
    });
  });

  it("counts a window per key", async () => {
    const one = claimIpKey("203.0.113.7");
    const other = claimIpKey("198.51.100.9");
    for (let attempt = 0; attempt < 3; attempt++) {
      await store.consumeQuota(one, 3, 3600);
    }

    expect((await store.consumeQuota(one, 3, 3600)).allowed).toBe(false);
    expect(await store.consumeQuota(other, 3, 3600)).toEqual(
      expect.objectContaining({ allowed: true, remaining: 2 }),
    );
  });

  it("keeps concurrent quota takes inside the limit", async () => {
    const key = claimIpKey("203.0.113.7");
    const takes = await Promise.all(
      Array.from({ length: 6 }, () => store.consumeQuota(key, 3, 3600)),
    );

    expect(takes.filter((decision) => decision.allowed)).toHaveLength(3);
    expect(takes.map((decision) => decision.remaining)).toEqual([2, 1, 0, 0, 0, 0]);
  });

  it("counts a chain's daily mints and refuses past the cap", async () => {
    expect(await store.consumeMintQuota(88882, 3)).toEqual({
      allowed: true,
      remaining: 2,
      resetAt: NEXT_MIDNIGHT,
      chainId: 88882,
      day: "2026-12-15",
      token: expect.any(String),
    });
    await store.consumeMintQuota(88882, 3);
    expect(await store.consumeMintQuota(88882, 3)).toEqual({
      allowed: true,
      remaining: 0,
      resetAt: NEXT_MIDNIGHT,
      chainId: 88882,
      day: "2026-12-15",
      token: expect.any(String),
    });
    expect(await store.consumeMintQuota(88882, 3)).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: NEXT_MIDNIGHT,
      chainId: 88882,
      day: "2026-12-15",
      token: expect.any(String),
    });
  });

  it("resets the daily counter at 00:00 UTC", async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await store.consumeMintQuota(88882, 3);
    }
    expect((await store.consumeMintQuota(88882, 3)).allowed).toBe(false);

    vi.setSystemTime(Date.UTC(2026, 11, 16, 0, 0, 1));
    expect(await store.consumeMintQuota(88882, 3)).toEqual({
      allowed: true,
      remaining: 2,
      resetAt: Date.UTC(2026, 11, 17) / 1000,
      chainId: 88882,
      day: "2026-12-16",
      token: expect.any(String),
    });
  });

  it("counts each chain's daily mints separately", async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await store.consumeMintQuota(88882, 3);
    }
    expect((await store.consumeMintQuota(88882, 3)).allowed).toBe(false);

    expect(await store.consumeMintQuota(84532, 3)).toEqual(
      expect.objectContaining({ allowed: true, remaining: 2 }),
    );
  });

  it("treats a daily cap of 0 as claims paused", async () => {
    expect(await store.consumeMintQuota(88882, 0)).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: NEXT_MIDNIGHT,
      chainId: 88882,
      day: "2026-12-15",
      token: expect.any(String),
    });
  });

  it("does not let refusals spend the day's count", async () => {
    const taken: MintQuota[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      const decision = await store.consumeMintQuota(88882, 3);
      expect(decision.allowed).toBe(attempt < 3);
      taken.push(decision);
    }

    // Three takes happened; the two refusals counted nothing, so releasing
    // one taken unit frees a slot for the next visitor.
    await store.releaseMintQuota(taken[2] as MintQuota);
    expect(await store.consumeMintQuota(88882, 3)).toEqual({
      allowed: true,
      remaining: 0,
      resetAt: NEXT_MIDNIGHT,
      chainId: 88882,
      day: "2026-12-15",
      token: expect.any(String),
    });
  });

  it("gives back a mint unit that was taken but not used", async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      await store.consumeMintQuota(88882, 3);
    }
    const third = await store.consumeMintQuota(88882, 3);

    // The third attempt's mint is never sent or reverts: the route gives its
    // unit back, so a failed mint does not spend the day's count.
    await store.releaseMintQuota(third);

    expect(await store.consumeMintQuota(88882, 3)).toEqual({
      allowed: true,
      remaining: 0,
      resetAt: NEXT_MIDNIGHT,
      chainId: 88882,
      day: "2026-12-15",
      token: expect.any(String),
    });
    expect((await store.consumeMintQuota(88882, 3)).allowed).toBe(false);
  });

  it("gives back exactly one unit, however often the handle is released", async () => {
    const mint = await store.consumeMintQuota(88882, 1);
    await store.releaseMintQuota(mint);

    // A duplicate release (a catch and a finally, a retry after a timeout)
    // consumes nothing: the counter never drops below zero, so the
    // allowance is not inflated.
    await store.releaseMintQuota(mint);
    expect(await store.consumeMintQuota(88882, 1)).toEqual({
      allowed: true,
      remaining: 0,
      resetAt: NEXT_MIDNIGHT,
      chainId: 88882,
      day: "2026-12-15",
      token: expect.any(String),
    });
  });

  it("keeps concurrent mint takes inside the cap", async () => {
    const takes = await Promise.all(
      Array.from({ length: 6 }, () => store.consumeMintQuota(88882, 3)),
    );

    expect(takes.filter((decision) => decision.allowed)).toHaveLength(3);
  });

  it("gives a unit back only to the day it was counted in", async () => {
    const mint = await store.consumeMintQuota(88882, 3);

    // The relay reverts just after midnight: the release must not touch the
    // new day's counter.
    vi.setSystemTime(Date.UTC(2026, 11, 16, 0, 0, 3));
    await store.releaseMintQuota(mint);

    expect(await store.consumeMintQuota(88882, 3)).toEqual({
      allowed: true,
      remaining: 2,
      resetAt: Date.UTC(2026, 11, 17) / 1000,
      chainId: 88882,
      day: "2026-12-16",
      token: expect.any(String),
    });
  });

  it("ignores a release whose day has no counter", async () => {
    await store.releaseMintQuota({ chainId: 88882, day: "2026-12-15", token: "f".repeat(32) });

    // Nothing was planted: the day's first consume gets the full allowance.
    expect(await store.consumeMintQuota(88882, 1)).toEqual(
      expect.objectContaining({ allowed: true, remaining: 0, day: "2026-12-15" }),
    );
  });

  it("holds one pending claim per wallet and chain", async () => {
    const pending = await store.acquirePending(WALLET, 88882, 300);
    expect(pending).toEqual({ wallet: WALLET, chainId: 88882, token: expect.any(String) });

    expect(await store.acquirePending(WALLET, 88882, 300)).toBeNull();
    // The same wallet on another chain, and another wallet on the same chain,
    // are different locks.
    expect(await store.acquirePending(WALLET, 84532, 300)).not.toBeNull();
    expect(await store.acquirePending(OTHER_WALLET, 88882, 300)).not.toBeNull();
  });

  it("lets only the owner release a pending lock", async () => {
    const pending = await store.acquirePending(WALLET, 88882, 300);
    expect(pending).not.toBeNull();

    const foreign: PendingClaim = {
      wallet: WALLET,
      chainId: 88882,
      token: "f".repeat(32),
    };
    await store.releasePending(foreign);
    expect(await store.acquirePending(WALLET, 88882, 300)).toBeNull();

    await store.releasePending(pending as PendingClaim);
    expect(await store.acquirePending(WALLET, 88882, 300)).not.toBeNull();
  });

  it("keeps a re-acquired lock when a stale handle is released", async () => {
    const stale = await store.acquirePending(WALLET, 88882, 60);
    vi.setSystemTime(NOW + 61 * 1000);

    const current = await store.acquirePending(WALLET, 88882, 60);
    expect(current).not.toBeNull();

    await store.releasePending(stale as PendingClaim);
    // The newer claim flow still holds its lock.
    expect(await store.acquirePending(WALLET, 88882, 60)).toBeNull();
  });

  it("frees the pending lock when its TTL passes", async () => {
    await store.acquirePending(WALLET, 88882, 60);
    vi.setSystemTime(NOW + 61 * 1000);

    expect(await store.acquirePending(WALLET, 88882, 60)).not.toBeNull();
  });

  it("keeps concurrent pending claims single", async () => {
    const acquires = await Promise.all(
      Array.from({ length: 6 }, () => store.acquirePending(WALLET, 88882, 300)),
    );

    expect(acquires.filter((pending) => pending !== null)).toHaveLength(1);
  });

  it("rejects inputs no route should ever pass", async () => {
    await expect(store.issueNonce(0)).rejects.toThrow(RangeError);
    await expect(store.issueNonce(1.5)).rejects.toThrow(RangeError);

    await expect(store.consumeQuota("", 3, 60)).rejects.toThrow(RangeError);
    await expect(store.consumeQuota("  ", 3, 60)).rejects.toThrow(RangeError);
    await expect(store.consumeQuota("k", 0, 60)).rejects.toThrow(RangeError);
    await expect(store.consumeQuota("k", 3, 0)).rejects.toThrow(RangeError);

    await expect(store.consumeMintQuota(0, 3)).rejects.toThrow(RangeError);
    await expect(store.consumeMintQuota(-1, 3)).rejects.toThrow(RangeError);
    await expect(store.consumeMintQuota(88882, -1)).rejects.toThrow(RangeError);
    await expect(
      store.releaseMintQuota({ chainId: 0, day: "2026-12-15", token: "f".repeat(32) }),
    ).rejects.toThrow(RangeError);
    await expect(
      store.releaseMintQuota({ chainId: 88882, day: "15-12-2026", token: "f".repeat(32) }),
    ).rejects.toThrow(RangeError);

    await expect(store.acquirePending("0xnope", 88882, 300)).rejects.toThrow(RangeError);
    await expect(store.acquirePending(WALLET, 0, 300)).rejects.toThrow(RangeError);
    await expect(store.acquirePending(WALLET, 88882, 0)).rejects.toThrow(RangeError);

    const invalid: PendingClaim = { wallet: "0xnope", chainId: 88882, token: "f".repeat(32) };
    await expect(store.releasePending(invalid)).rejects.toThrow(RangeError);
  });
});
