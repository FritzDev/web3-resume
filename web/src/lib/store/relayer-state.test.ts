import type { Redis } from "@upstash/redis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAbuseStore } from "./memory";
import { FakeRedis } from "./testing";
import type { AbuseStore, LockHandle, MintRecord } from "./types";
import { UpstashAbuseStore } from "./upstash";

/**
 * What the relayer keeps in the store — the per-chain send lock and the record
 * of a sent mint — run against the memory store and against the Upstash store
 * over a fake Redis, like the abuse limits in `behaviour.test.ts`.
 */

const NOW = Date.UTC(2026, 11, 15, 12, 30, 0);
const TX_HASH = `0x${"ab".repeat(32)}`;
const OTHER_HASH = `0x${"cd".repeat(32)}`;

const RECORD: MintRecord = {
  pending: { wallet: `0x${"ab".repeat(20)}`, chainId: 88882, token: "a".repeat(32) },
  quota: { chainId: 88882, day: "2026-12-15", token: "b".repeat(32) },
  hashes: [TX_HASH],
  sentAt: NOW,
};

const STORE_FACTORIES: Record<string, () => AbuseStore> = {
  memory: () => new MemoryAbuseStore(),
  upstash: () => new UpstashAbuseStore(new FakeRedis() as unknown as Redis),
};

describe.each(Object.entries(STORE_FACTORIES))("relayer state (%s)", (_name, makeStore) => {
  let store: AbuseStore;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    store = makeStore();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("locks", () => {
    it("is held by one taker at a time, per name", async () => {
      const first = await store.acquireLock("relayer:send:88882", 30);
      expect(first).toEqual({ name: "relayer:send:88882", token: expect.any(String) });

      expect(await store.acquireLock("relayer:send:88882", 30)).toBeNull();
      expect(await store.acquireLock("relayer:send:84532", 30)).not.toBeNull();
    });

    it("lets exactly one of many concurrent takers win", async () => {
      const takes = await Promise.all(
        Array.from({ length: 8 }, () => store.acquireLock("relayer:send:88882", 30)),
      );

      expect(takes.filter((lock) => lock !== null)).toHaveLength(1);
    });

    it("frees the name on release, and only for the owner", async () => {
      const lock = (await store.acquireLock("relayer:send:88882", 30)) as LockHandle;

      await store.releaseLock({ name: lock.name, token: "f".repeat(32) });
      expect(await store.acquireLock("relayer:send:88882", 30)).toBeNull();

      await store.releaseLock(lock);
      expect(await store.acquireLock("relayer:send:88882", 30)).not.toBeNull();
    });

    it("expires on its own, and a stale release leaves the new holder alone", async () => {
      const stale = (await store.acquireLock("relayer:send:88882", 30)) as LockHandle;
      vi.setSystemTime(NOW + 31 * 1000);

      const current = await store.acquireLock("relayer:send:88882", 30);
      expect(current).not.toBeNull();

      await store.releaseLock(stale);
      expect(await store.acquireLock("relayer:send:88882", 30)).toBeNull();
    });

    it("refuses names and lifetimes no caller should pass", async () => {
      await expect(store.acquireLock("", 30)).rejects.toThrow(RangeError);
      await expect(store.acquireLock("Has Spaces", 30)).rejects.toThrow(RangeError);
      await expect(store.acquireLock("relayer:send:1", 0)).rejects.toThrow(RangeError);
      await expect(store.releaseLock({ name: "bad name", token: "f".repeat(32) })).rejects.toThrow(
        RangeError,
      );
    });
  });

  describe("mint records", () => {
    it("reads back what was saved, under the chain and the hash", async () => {
      await store.saveMintRecord(88882, TX_HASH, RECORD, 3600);

      expect(await store.loadMintRecord(88882, TX_HASH)).toEqual(RECORD);
      expect(await store.loadMintRecord(84532, TX_HASH)).toBeNull();
      expect(await store.loadMintRecord(88882, OTHER_HASH)).toBeNull();
    });

    it("overwrites a record, as a replacement adds a hash", async () => {
      await store.saveMintRecord(88882, TX_HASH, RECORD, 3600);
      const replaced = { ...RECORD, hashes: [TX_HASH, OTHER_HASH], sentAt: NOW + 5000 };
      await store.saveMintRecord(88882, TX_HASH, replaced, 3600);

      expect(await store.loadMintRecord(88882, TX_HASH)).toEqual(replaced);
    });

    it("hands the record to exactly one taker", async () => {
      await store.saveMintRecord(88882, TX_HASH, RECORD, 3600);

      const takes = await Promise.all(
        Array.from({ length: 6 }, () => store.takeMintRecord(88882, TX_HASH)),
      );

      expect(takes.filter((record) => record !== null)).toHaveLength(1);
      expect(await store.loadMintRecord(88882, TX_HASH)).toBeNull();
    });

    it("forgets a record when its time is up", async () => {
      await store.saveMintRecord(88882, TX_HASH, RECORD, 60);
      vi.setSystemTime(NOW + 61 * 1000);

      expect(await store.loadMintRecord(88882, TX_HASH)).toBeNull();
      expect(await store.takeMintRecord(88882, TX_HASH)).toBeNull();
    });

    it("refuses a hash or chain no route should pass", async () => {
      await expect(store.saveMintRecord(88882, "0xabc", RECORD, 60)).rejects.toThrow(RangeError);
      await expect(store.loadMintRecord(88882, TX_HASH.toUpperCase())).rejects.toThrow(RangeError);
      await expect(store.takeMintRecord(0, TX_HASH)).rejects.toThrow(RangeError);
      await expect(store.saveMintRecord(88882, TX_HASH, RECORD, 0)).rejects.toThrow(RangeError);
    });
  });
});

describe("a stored record that is not a mint record", () => {
  it("is refused when read back, so a release never acts on it", async () => {
    const redis = new FakeRedis();
    const store = new UpstashAbuseStore(redis as unknown as Redis);
    await redis.set(`pov:tx:88882:${TX_HASH}`, JSON.stringify({ hashes: ["nope"] }));

    await expect(store.loadMintRecord(88882, TX_HASH)).rejects.toThrow();
    await expect(store.takeMintRecord(88882, TX_HASH)).rejects.toThrow();
  });

  it("is refused when it is not even JSON", async () => {
    const redis = new FakeRedis();
    const store = new UpstashAbuseStore(redis as unknown as Redis);
    await redis.set(`pov:tx:88882:${TX_HASH}`, "not json");

    await expect(store.loadMintRecord(88882, TX_HASH)).rejects.toThrow();
  });
});
