import type { Redis } from "@upstash/redis";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { claimIpKey } from "./ip";
import { FakeRedis } from "./testing";
import { UpstashAbuseStore } from "./upstash";

/** Dec 15 2026, 12:30 UTC. */
const NOW = Date.UTC(2026, 11, 15, 12, 30, 0);
const NEXT_MIDNIGHT = Date.UTC(2026, 11, 16) / 1000;
const WALLET = `0x${"ab".repeat(20)}`;

describe("UpstashAbuseStore", () => {
  let redis: FakeRedis;
  let store: UpstashAbuseStore;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    redis = new FakeRedis();
    store = new UpstashAbuseStore(redis as unknown as Redis);
  });

  it("consumes a nonce with one GETDEL, never a get-then-delete pair", async () => {
    const { nonce } = await store.issueNonce(600);

    expect(await store.consumeNonce(nonce)).toBe(true);
    expect(await store.consumeNonce(nonce)).toBe(false);

    // One GETDEL per call, and never a get-then-delete pair.
    expect(redis.commands.filter((command) => command.startsWith("getdel"))).toHaveLength(2);
    expect(redis.commands.some((command) => /^del /.test(command))).toBe(false);
    expect(redis.commands.some((command) => /^get /.test(command))).toBe(false);
  });

  it("refuses a malformed nonce before any round trip", async () => {
    await store.issueNonce(600);

    const before = [...redis.commands];
    expect(await store.consumeNonce("' OR 1=1--")).toBe(false);
    expect(redis.commands).toEqual(before);
  });

  it("stores a nonce under the nonce prefix with its TTL", async () => {
    const { nonce } = await store.issueNonce(600);
    const entry = redis.data.get(`pov:nonce:${nonce}`);

    expect(entry?.value).toBe("1");
    expect(entry?.expiresAtMs).toBe(NOW + 600 * 1000);
  });

  it("scopes a fixed window to the quota prefix and the caller's key", async () => {
    await store.consumeQuota(claimIpKey("203.0.113.7"), 3, 3600);

    const keys = [...redis.data.keys()];
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^pov:quota:claim-ip:203\.0\.113\.7:[0-9]+$/);
    expect(redis.data.get(keys[0] ?? "")?.value).toBe("1");
  });

  it("keeps a chain's day counter in the day-scoped key, with the TTL set once", async () => {
    await store.consumeMintQuota(88882, 100);
    const key = "pov:mint:88882:2026-12-15";
    const entryAfterFirst = redis.data.get(key);

    expect(entryAfterFirst?.value).toBe("1");
    const ttl = entryAfterFirst?.expiresAtMs;

    await store.consumeMintQuota(88882, 100);
    await store.consumeMintQuota(88882, 100);

    expect(redis.data.get(key)?.value).toBe("3");
    // The counter's TTL is set at creation and never extended.
    expect(redis.data.get(key)?.expiresAtMs).toBe(ttl);
  });

  it("gives back a mint unit with one decrement of the day's key", async () => {
    const mint = await store.consumeMintQuota(88882, 100);
    const evalsBefore = redis.commands.filter(
      (command) => command === "eval pov:mint:88882:2026-12-15",
    ).length;

    await store.releaseMintQuota(mint);

    expect(redis.data.get("pov:mint:88882:2026-12-15")?.value).toBe("0");
    // One atomic give-back script, never a bare DECR (which would plant a
    // key without a TTL) or a client-side srem-then-decr pair.
    expect(
      redis.commands.filter((command) => command === "eval pov:mint:88882:2026-12-15").length,
    ).toBe(evalsBefore + 1);
    expect(redis.commands.some((command) => command.startsWith("decr "))).toBe(false);
  });

  it("releases exactly one unit per handle, however often it is released", async () => {
    const mint = await store.consumeMintQuota(88882, 100);

    await store.releaseMintQuota(mint);
    await store.releaseMintQuota(mint);

    // The second release consumed no token and decremented nothing: the
    // counter never drops below zero.
    expect(redis.data.get("pov:mint:88882:2026-12-15")?.value).toBe("0");
    expect(redis.data.has("pov:mint:88882:2026-12-16")).toBe(false);
  });

  it("does not count a refused take", async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await store.consumeMintQuota(88882, 3);
    }

    // Three takes counted; the two refusals were given straight back inside
    // the take script, so the counter never passes the cap.
    expect(redis.data.get("pov:mint:88882:2026-12-15")?.value).toBe("3");
  });

  it("a release after midnight never touches the next day's counter", async () => {
    const mint = await store.consumeMintQuota(88882, 100);
    const ttl = redis.data.get("pov:mint:88882:2026-12-15")?.expiresAtMs;

    // The relay reverts just after 00:00 UTC: the release must give the old
    // day's counter its unit back and plant nothing on the new day.
    vi.setSystemTime(Date.UTC(2026, 11, 16, 0, 0, 3));
    await store.releaseMintQuota(mint);

    expect(redis.data.get("pov:mint:88882:2026-12-15")?.value).toBe("0");
    expect(redis.data.get("pov:mint:88882:2026-12-15")?.expiresAtMs).toBe(ttl);
    expect(redis.data.has("pov:mint:88882:2026-12-16")).toBe(false);
  });

  it("a release without a matching consume plants no counter", async () => {
    await store.releaseMintQuota({ chainId: 88882, day: "2026-12-15", token: "f".repeat(32) });
    expect(redis.data.has("pov:mint:88882:2026-12-15")).toBe(false);

    // The day's first consume still creates the counter with its TTL: a
    // stray release must not be able to block the SET NX that installs it.
    expect(await store.consumeMintQuota(88882, 100)).toEqual({
      allowed: true,
      remaining: 99,
      resetAt: NEXT_MIDNIGHT,
      chainId: 88882,
      day: "2026-12-15",
      token: expect.any(String),
    });
    expect(redis.data.get("pov:mint:88882:2026-12-15")?.expiresAtMs).toBe(
      NOW + 2 * 24 * 60 * 60 * 1000,
    );
  });

  it("reads the clock once, before the round trip it reports times from", async () => {
    // A response that arrives just after 00:00 UTC must not move the day the
    // call belongs to: the times the store reports are the times it acted on.
    let nowMs = Date.UTC(2026, 11, 15, 23, 59, 0);
    const lateRedis = new FakeRedis();
    const set = lateRedis.set.bind(lateRedis);
    lateRedis.set = (key, value, opts) => {
      nowMs += 2 * 60 * 1000;
      return set(key, value, opts);
    };
    const runScript = lateRedis.eval.bind(lateRedis);
    lateRedis.eval = (script, keys, args) => {
      nowMs += 2 * 60 * 1000;
      return runScript(script, keys, args);
    };
    const lateStore = new UpstashAbuseStore(lateRedis as unknown as Redis, {
      now: () => nowMs,
    });

    const { expiresAt } = await lateStore.issueNonce(600);
    expect(expiresAt).toBe(Date.UTC(2026, 11, 15, 23, 59, 0) / 1000 + 600);

    nowMs = Date.UTC(2026, 11, 15, 23, 59, 0);
    const decision = await lateStore.consumeMintQuota(88882, 100);
    expect(decision.resetAt).toBe(Date.UTC(2026, 11, 16) / 1000);
    expect([...lateRedis.data.keys()].filter((key) => key.startsWith("pov:mint:"))).toEqual([
      "pov:mint:88882:2026-12-15",
    ]);
  });

  it("sets a fixed window's TTL on the first hit only, like Upstash's script", async () => {
    await store.consumeQuota(claimIpKey("203.0.113.7"), 3, 3600);
    const key = [...redis.data.keys()][0] ?? "";
    const ttl = redis.data.get(key)?.expiresAtMs;

    // A later hit in the same window advances the clock; if the fake
    // refreshed the TTL (real Upstash never does), the expiry would move.
    vi.setSystemTime(NOW + 60 * 1000);
    await store.consumeQuota(claimIpKey("203.0.113.7"), 3, 3600);

    expect(redis.data.get(key)?.value).toBe("2");
    expect(redis.data.get(key)?.expiresAtMs).toBe(ttl);
  });

  it("starts a new day counter on a new UTC day", async () => {
    await store.consumeMintQuota(88882, 100);
    vi.setSystemTime(Date.UTC(2026, 11, 16, 0, 0, 1));

    await store.consumeMintQuota(88882, 100);

    expect([...redis.data.keys()].sort()).toEqual([
      "pov:mint:88882:2026-12-15",
      "pov:mint:88882:2026-12-16",
    ]);
  });

  it("acquires the pending lock with one SET and a lowercase key", async () => {
    const mixedCase = `0x${"AB".repeat(20)}`;
    const pending = await store.acquirePending(mixedCase, 88882, 300);

    expect(pending?.wallet).toBe(mixedCase.toLowerCase());
    const key = "pov:pending:0xabababababababababababababababababababab:88882";
    expect(redis.data.get(key)?.value).toBe(pending?.token);
    expect(redis.data.get(key)?.expiresAtMs).toBe(NOW + 300 * 1000);

    expect(await store.acquirePending(mixedCase, 88882, 300)).toBeNull();
  });

  it("releases the pending lock by comparing the holder's token", async () => {
    const pending = await store.acquirePending(WALLET, 88882, 300);
    const key = "pov:pending:0xabababababababababababababababababababab:88882";

    // A handle with a foreign token must not unlock anything.
    await store.releasePending({ wallet: WALLET, chainId: 88882, token: "f".repeat(32) });
    expect(redis.data.has(key)).toBe(true);

    await store.releasePending(pending as { wallet: string; chainId: number; token: string });
    expect(redis.data.has(key)).toBe(false);
  });

  it("validates its inputs before any round trip", async () => {
    await expect(store.acquirePending("0xnope", 88882, 300)).rejects.toThrow(RangeError);
    await expect(store.consumeMintQuota(0, 3)).rejects.toThrow(RangeError);
    await expect(
      store.releaseMintQuota({ chainId: 0, day: "2026-12-15", token: "f".repeat(32) }),
    ).rejects.toThrow(RangeError);
    await expect(
      store.releaseMintQuota({ chainId: 88882, day: "15-12-2026", token: "f".repeat(32) }),
    ).rejects.toThrow(RangeError);
    await expect(store.consumeQuota("", 3, 60)).rejects.toThrow(RangeError);

    expect(redis.commands).toEqual([]);
  });
});
