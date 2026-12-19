import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLAIM_ABUSE_LIMITS, MINT_RECORD_TTL_SECONDS, type MintRecord } from "@/lib/store";
import {
  DROPPED_AFTER_MS,
  handleClaim,
  handleStatus,
  MAX_REPLACEMENTS,
  STUCK_AFTER_MS,
} from "./handlers";
import {
  CHAIN_ID,
  createHarness,
  getStatus,
  OTHER_CHAIN_ID,
  PREVIEW_CHAIN_ID,
  post,
  REPLACEMENT_HASH,
  signedClaim,
  type TestHarness,
  TX_HASH,
} from "./testing";

let harness: TestHarness;
let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  harness = createHarness();
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const deps = () => harness.deps;

async function status(chainId: number | string, txHash: string, headers?: Record<string, string>) {
  const response = await handleStatus(getStatus(chainId, txHash, headers), deps);
  return { response, body: (await response.json()) as Record<string, unknown> };
}

/** A claim through the route, which leaves its record behind. */
async function claim() {
  const signed = await signedClaim(harness);
  const response = await handleClaim(post("claim", signed.body), deps);
  expect(response.status).toBe(200);
  const { txHash } = (await response.json()) as { txHash: `0x${string}` };
  return { signed, txHash };
}

/** Whether the wallet can start another claim: its pending lock is free. */
async function walletIsFree(wallet: string) {
  const again = await harness.store.acquirePending(wallet, CHAIN_ID, 60);
  if (again !== null) await harness.store.releasePending(again);
  return again !== null;
}

/** The day's mint allowance the store still offers; probing takes one unit and gives it back. */
async function unitsLeft() {
  const probe = await harness.store.consumeMintQuota(CHAIN_ID, CLAIM_ABUSE_LIMITS.perChainPerDay);
  await harness.store.releaseMintQuota(probe);
  return probe.remaining + 1;
}

describe("the claim route's record of a sent mint", () => {
  it("keeps the wallet's lock and the day's unit while the mint settles", async () => {
    const { signed, txHash } = await claim();

    const record = await harness.store.loadMintRecord(CHAIN_ID, txHash);
    expect(record).toEqual({
      pending: {
        wallet: signed.account.address.toLowerCase(),
        chainId: CHAIN_ID,
        token: expect.any(String),
      },
      quota: { chainId: CHAIN_ID, day: "2030-01-01", token: expect.any(String) },
      hashes: [txHash],
      sentAt: harness.nowSeconds() * 1000,
    });
    expect(await walletIsFree(signed.account.address)).toBe(false);
  });

  it("still answers the claim when the record cannot be written", async () => {
    vi.spyOn(harness.store, "saveMintRecord").mockRejectedValue(new Error("redis down"));
    const signed = await signedClaim(harness);

    const response = await handleClaim(post("claim", signed.body), deps);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ txHash: TX_HASH });
    expect(errorLog).toHaveBeenCalledWith("[pov] record failed: Error");
  });

  it("keeps the record for an hour", () => {
    expect(MINT_RECORD_TTL_SECONDS).toBe(3600);
  });
});

describe("GET /api/pov/status", () => {
  it("is pending while the transaction waits in the pool", async () => {
    const { txHash } = await claim();
    harness.setTxState(txHash, { state: "pending" });

    const { response, body } = await status(CHAIN_ID, txHash);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({ status: "pending", txHash });
  });

  it("is confirmed with the token id, and frees the wallet's lock but keeps the unit", async () => {
    const { signed, txHash } = await claim();
    const unitsBefore = await unitsLeft();
    harness.setTxState(txHash, { state: "confirmed", tokenId: 42n });

    const { response, body } = await status(CHAIN_ID, txHash);

    expect(response.status).toBe(200);
    expect(body).toEqual({ status: "confirmed", txHash, tokenId: "42" });
    expect(await walletIsFree(signed.account.address)).toBe(true);
    // The mint happened: its unit of the day stays counted.
    expect(await unitsLeft()).toBe(unitsBefore);
    expect(await harness.store.loadMintRecord(CHAIN_ID, txHash)).toBeNull();
  });

  it("answers confirmed again to a later poll, with nothing left to release", async () => {
    const { txHash } = await claim();
    harness.setTxState(txHash, { state: "confirmed", tokenId: 7n });

    await status(CHAIN_ID, txHash);
    const { body } = await status(CHAIN_ID, txHash);

    expect(body).toEqual({ status: "confirmed", txHash, tokenId: "7" });
  });

  it("is failed after a revert, freeing the wallet and giving the unit back", async () => {
    const { signed, txHash } = await claim();
    const unitsBefore = await unitsLeft();
    harness.setTxState(txHash, { state: "reverted" });

    const { response, body } = await status(CHAIN_ID, txHash);

    expect(response.status).toBe(200);
    expect(body).toEqual({ status: "failed", txHash });
    expect(await walletIsFree(signed.account.address)).toBe(true);
    expect(await unitsLeft()).toBe(unitsBefore + 1);
  });

  it("releases once however many polls see the final state together", async () => {
    const { txHash } = await claim();
    const unitsBefore = await unitsLeft();
    harness.setTxState(txHash, { state: "reverted" });

    await Promise.all(Array.from({ length: 5 }, () => status(CHAIN_ID, txHash)));

    expect(await unitsLeft()).toBe(unitsBefore + 1);
  });

  it("waits for a transaction no node knows yet, then calls it dropped and frees the wallet", async () => {
    const { signed, txHash } = await claim();
    const unitsBefore = await unitsLeft();

    harness.advance(DROPPED_AFTER_MS / 1000 - 1);
    expect((await status(CHAIN_ID, txHash)).body).toEqual({ status: "pending", txHash });
    expect(await walletIsFree(signed.account.address)).toBe(false);

    harness.advance(1);
    const { body } = await status(CHAIN_ID, txHash);

    expect(body).toEqual({ status: "failed", txHash });
    expect(await walletIsFree(signed.account.address)).toBe(true);
    expect(await unitsLeft()).toBe(unitsBefore + 1);
  });

  it("confirms the replacement when the original was never mined", async () => {
    const { txHash } = await claim();
    const record = await harness.store.loadMintRecord(CHAIN_ID, txHash);
    expect(record).not.toBeNull();
    await harness.store.saveMintRecord(
      CHAIN_ID,
      txHash,
      { ...(record as MintRecord), hashes: [txHash, REPLACEMENT_HASH] },
      60,
    );
    harness.setTxState(REPLACEMENT_HASH, { state: "confirmed", tokenId: 3n });

    const { body } = await status(CHAIN_ID, txHash);

    expect(body).toEqual({ status: "confirmed", txHash: REPLACEMENT_HASH, tokenId: "3" });
  });

  it("answers 404 for a hash the server never sent and no node knows", async () => {
    const { response, body } = await status(CHAIN_ID, TX_HASH);

    expect(response.status).toBe(404);
    expect(body).toEqual({ error: "error" });
  });

  it("answers 404 for a mined transaction that is not the relayer's mint", async () => {
    harness.setTxState(TX_HASH, { state: "foreign" });

    expect((await status(CHAIN_ID, TX_HASH)).response.status).toBe(404);
  });

  it("reports a reverted mint it holds no record of as failed, without releasing anything", async () => {
    harness.setTxState(TX_HASH, { state: "reverted" });

    const { response, body } = await status(CHAIN_ID, TX_HASH);

    expect(response.status).toBe(200);
    expect(body).toEqual({ status: "failed", txHash: TX_HASH });
  });

  it("accepts the hash in any case", async () => {
    const { txHash } = await claim();
    harness.setTxState(txHash, { state: "pending" });

    const { body } = await status(CHAIN_ID, `0x${txHash.slice(2).toUpperCase()}`);

    expect(body).toEqual({ status: "pending", txHash });
  });

  describe("a transaction stuck in the pool", () => {
    it("is left alone before its time is up", async () => {
      const { txHash } = await claim();
      harness.setTxState(txHash, { state: "pending" });
      harness.advance(STUCK_AFTER_MS / 1000 - 1);

      await status(CHAIN_ID, txHash);

      expect(harness.sped).toEqual([]);
    });

    it("is replaced once, and the status keeps answering with the hash the visitor holds", async () => {
      const { txHash } = await claim();
      harness.setTxState(txHash, { state: "pending" });
      harness.setTxState(REPLACEMENT_HASH, { state: "pending" });
      harness.advance(STUCK_AFTER_MS / 1000);

      const first = await status(CHAIN_ID, txHash);
      const second = await status(CHAIN_ID, txHash);

      expect(harness.sped).toEqual([txHash]);
      expect(first.body).toEqual({ status: "pending", txHash });
      // The record is keyed by the hash the claim returned: that is the one to poll.
      expect(second.body).toEqual({ status: "pending", txHash });
      const record = await harness.store.loadMintRecord(CHAIN_ID, txHash);
      expect(record?.hashes).toEqual([txHash, REPLACEMENT_HASH]);
      expect(record?.sentAt).toBe(harness.nowSeconds() * 1000);
    });

    it("settles through the hash it was given once the replacement is mined, and frees the wallet", async () => {
      const { signed, txHash } = await claim();
      harness.setTxState(txHash, { state: "pending" });
      harness.setTxState(REPLACEMENT_HASH, { state: "pending" });
      harness.advance(STUCK_AFTER_MS / 1000);
      await status(CHAIN_ID, txHash);
      const polled = (await status(CHAIN_ID, txHash)).body.txHash as string;
      harness.setTxState(txHash, { state: "unknown" });
      harness.setTxState(REPLACEMENT_HASH, { state: "confirmed", tokenId: 7n });

      const { body } = await status(CHAIN_ID, polled);

      expect(body).toEqual({ status: "confirmed", txHash: REPLACEMENT_HASH, tokenId: "7" });
      expect(await harness.store.loadMintRecord(CHAIN_ID, txHash)).toBeNull();
      expect(await walletIsFree(signed.account.address.toLowerCase())).toBe(true);
    });

    it("fails the mint through the hash it was given when every hash was dropped", async () => {
      const { signed, txHash } = await claim();
      const unitsBefore = await unitsLeft();
      harness.setTxState(txHash, { state: "pending" });
      harness.setTxState(REPLACEMENT_HASH, { state: "pending" });
      harness.advance(STUCK_AFTER_MS / 1000);
      await status(CHAIN_ID, txHash);
      const polled = (await status(CHAIN_ID, txHash)).body.txHash as string;
      harness.setTxState(txHash, { state: "unknown" });
      harness.setTxState(REPLACEMENT_HASH, { state: "unknown" });
      harness.advance(DROPPED_AFTER_MS / 1000);

      const { response, body } = await status(CHAIN_ID, polled);

      expect(response.status).toBe(200);
      expect(body).toEqual({ status: "failed", txHash });
      expect(await walletIsFree(signed.account.address.toLowerCase())).toBe(true);
      expect(await unitsLeft()).toBe(unitsBefore + 1);
    });

    it("decides again on the record it holds after taking the lock", async () => {
      const { txHash } = await claim();
      harness.setTxState(txHash, { state: "pending" });
      harness.advance(STUCK_AFTER_MS / 1000);
      // Another poll replaced the mint just before this one took the lock: the
      // record this poll loaded is stale, and a second replacement is not due.
      const realLoad = harness.store.loadMintRecord.bind(harness.store);
      let loads = 0;
      harness.store.loadMintRecord = async (chainId, hash) => {
        const record = await realLoad(chainId, hash);
        loads += 1;
        if (loads === 1 && record !== null) {
          await harness.store.saveMintRecord(
            chainId,
            hash,
            {
              ...record,
              hashes: [...record.hashes, REPLACEMENT_HASH],
              sentAt: harness.nowSeconds() * 1000,
            },
            MINT_RECORD_TTL_SECONDS,
          );
        }
        return record;
      };

      await status(CHAIN_ID, txHash);

      expect(harness.sped).toEqual([]);
      expect((await realLoad(CHAIN_ID, txHash))?.hashes).toEqual([txHash, REPLACEMENT_HASH]);
    });

    it("does not bring back a record that settled while the poll waited for the lock", async () => {
      const { txHash } = await claim();
      harness.setTxState(txHash, { state: "pending" });
      harness.advance(STUCK_AFTER_MS / 1000);
      const realAcquire = harness.store.acquireLock.bind(harness.store);
      harness.store.acquireLock = async (key, ttl) => {
        await harness.store.takeMintRecord(CHAIN_ID, txHash);
        return realAcquire(key, ttl);
      };

      await status(CHAIN_ID, txHash);

      expect(harness.sped).toEqual([]);
      expect(await harness.store.loadMintRecord(CHAIN_ID, txHash)).toBeNull();
    });

    it("is replaced at most a bounded number of times", async () => {
      const { txHash } = await claim();
      harness.setTxState(txHash, { state: "pending" });
      let count = 0;
      harness.setSpeedUp(async () => {
        count += 1;
        const hash = `0x${count.toString(16).padStart(64, "0")}` as const;
        harness.setTxState(hash, { state: "pending" });
        return hash;
      });

      for (let poll = 0; poll < MAX_REPLACEMENTS + 3; poll++) {
        harness.advance(STUCK_AFTER_MS / 1000);
        await status(CHAIN_ID, txHash);
      }

      expect(count).toBe(MAX_REPLACEMENTS);
    });

    it("lets one of two simultaneous polls do the replacing", async () => {
      const { txHash } = await claim();
      harness.setTxState(txHash, { state: "pending" });
      harness.advance(STUCK_AFTER_MS / 1000);
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      harness.setSpeedUp(async (_chainId, hash) => {
        harness.sped.push(hash);
        await gate;
        return REPLACEMENT_HASH;
      });

      const polls = Promise.all([status(CHAIN_ID, txHash), status(CHAIN_ID, txHash)]);
      await vi.waitFor(() => expect(harness.sped.length).toBeGreaterThan(0));
      release();
      await polls;

      expect(harness.sped).toHaveLength(1);
    });

    it("keeps waiting on the original when the replacement cannot be sent", async () => {
      const { txHash } = await claim();
      harness.setTxState(txHash, { state: "pending" });
      harness.setSpeedUp(async () => {
        throw new Error("replacement underpriced");
      });
      harness.advance(STUCK_AFTER_MS / 1000);

      const { response, body } = await status(CHAIN_ID, txHash);

      expect(response.status).toBe(200);
      expect(body).toEqual({ status: "pending", txHash });
      expect(errorLog).toHaveBeenCalledWith("[pov] replace failed: Error");
      // The lock is free again, so the next poll may try.
      expect(
        await harness.store.acquireLock(`replace:${CHAIN_ID}:${txHash.slice(2)}`, 5),
      ).not.toBeNull();
    });
  });

  it("answers 404 for a pooled transaction that is not one of the relayer's mints", async () => {
    harness.setTxState(TX_HASH, { state: "foreign" });

    const { response, body } = await status(CHAIN_ID, TX_HASH);

    expect(response.status).toBe(404);
    expect(body).toEqual({ error: "error" });
  });

  describe("rejections", () => {
    it.each([
      ["a missing chain id", { chainId: null, txHash: TX_HASH }],
      ["a chain id with letters", { chainId: "31001x", txHash: TX_HASH }],
      ["a chain id with a leading zero", { chainId: "031001", txHash: TX_HASH }],
      ["a negative chain id", { chainId: "-1", txHash: TX_HASH }],
      ["a fractional chain id", { chainId: "1.5", txHash: TX_HASH }],
      ["an enormous chain id", { chainId: "9".repeat(30), txHash: TX_HASH }],
      ["a missing hash", { chainId: String(CHAIN_ID), txHash: null }],
      ["a short hash", { chainId: String(CHAIN_ID), txHash: "0xabc" }],
      ["a hash without 0x", { chainId: String(CHAIN_ID), txHash: "ab".repeat(32) }],
      ["a hash with a non-hex digit", { chainId: String(CHAIN_ID), txHash: `0x${"g".repeat(64)}` }],
    ])("answers a plain 400 for %s", async (_label, params) => {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value !== null) query.set(key, value);
      }
      const response = await handleStatus(
        new Request(`http://localhost/api/pov/status?${query}`, {
          headers: { "x-real-ip": "203.0.113.7" },
        }),
        deps,
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "error" });
    });

    it("refuses a chain the registry does not serve, and one with no contract", async () => {
      const unknown = await status(999999, TX_HASH);
      const preview = await status(PREVIEW_CHAIN_ID, TX_HASH);

      expect(unknown.response.status).toBe(400);
      expect(unknown.body).toEqual({ error: "unsupported_chain" });
      expect(preview.body).toEqual({ error: "unsupported_chain" });
    });

    it("limits polls per IP, with retryAfter, and stops asking the chain", async () => {
      const inspect = vi.spyOn(harness.deps.tracker, "inspect");
      for (let poll = 0; poll < CLAIM_ABUSE_LIMITS.statusPerIpPerHour; poll++) {
        await status(CHAIN_ID, TX_HASH);
      }
      const callsBefore = inspect.mock.calls.length;

      const { response, body } = await status(CHAIN_ID, TX_HASH);

      expect(response.status).toBe(429);
      expect(body).toEqual({ error: "rate_limited", retryAfter: expect.any(Number) });
      expect(response.headers.get("retry-after")).toBe(String(body.retryAfter));
      expect(inspect.mock.calls.length).toBe(callsBefore);
    });

    it("counts each network's polls apart", async () => {
      for (let poll = 0; poll < CLAIM_ABUSE_LIMITS.statusPerIpPerHour; poll++) {
        await status(CHAIN_ID, TX_HASH);
      }

      const other = await status(CHAIN_ID, TX_HASH, { "x-real-ip": "198.51.100.9" });

      expect(other.response.status).toBe(404);
    });

    it("answers a retryable 502 when the chain cannot be reached", async () => {
      const { txHash } = await claim();
      vi.spyOn(harness.deps.tracker, "inspect").mockRejectedValue(
        new Error("https://rpc.test/key"),
      );

      const { response, body } = await status(CHAIN_ID, txHash);

      expect(response.status).toBe(502);
      expect(body).toEqual({ error: "error" });
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain("rpc.test");
    });

    it("keeps the wallet's lock when the chain cannot be reached", async () => {
      const { signed, txHash } = await claim();
      vi.spyOn(harness.deps.tracker, "inspect").mockRejectedValue(new Error("down"));

      await status(CHAIN_ID, txHash);

      expect(await walletIsFree(signed.account.address)).toBe(false);
    });

    it("returns no internal detail when something unexpected throws", async () => {
      const response = await handleStatus(getStatus(CHAIN_ID, TX_HASH), () => {
        throw new Error("secret detail");
      });

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "error" });
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain("secret detail");
    });

    it("lets the next poll settle when the record cannot be taken", async () => {
      const { signed, txHash } = await claim();
      harness.setTxState(txHash, { state: "reverted" });
      const take = vi
        .spyOn(harness.store, "takeMintRecord")
        .mockRejectedValueOnce(new Error("redis down"));

      const first = await status(CHAIN_ID, txHash);
      expect(first.body).toEqual({ status: "failed", txHash });
      expect(await walletIsFree(signed.account.address)).toBe(false);

      take.mockRestore();
      await status(CHAIN_ID, txHash);
      expect(await walletIsFree(signed.account.address)).toBe(true);
    });
  });

  it("serves the status handler on GET only, and opts out of caching", async () => {
    vi.doMock("./deps", () => ({ getPovDeps: () => harness.deps }));
    const route = await import("@/app/api/pov/status/route");
    expect(route.dynamic).toBe("force-dynamic");
    expect(Object.keys(route).filter((key) => /^[A-Z]+$/.test(key))).toEqual(["GET"]);

    const response = await route.GET(getStatus(OTHER_CHAIN_ID, TX_HASH));

    expect(response.status).toBe(404);
    vi.doUnmock("./deps");
  });
});
