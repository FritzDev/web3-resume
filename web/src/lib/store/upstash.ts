import { Ratelimit } from "@upstash/ratelimit";
import type { Redis } from "@upstash/redis";
import {
  nextUtcMidnight,
  parseMintRecord,
  randomToken,
  requireLockName,
  requireNonNegativeInteger,
  requirePositiveInteger,
  requireQuotaKey,
  requireTxHash,
  requireUtcDay,
  requireWallet,
  TOKEN_PATTERN,
  utcDay,
} from "./shared";
import type {
  AbuseStore,
  IssuedNonce,
  LockHandle,
  MintQuota,
  MintRecord,
  PendingClaim,
  QuotaDecision,
} from "./types";

/** Key prefixes, one capability each, so the key spaces cannot overlap. */
const QUOTA_PREFIX = "pov:quota";
const NONCE_PREFIX = "pov:nonce";
const MINT_PREFIX = "pov:mint";
/** Day-scoped sets of the taken units' tokens, one per chain. */
const MINT_UNIT_PREFIX = "pov:mint-unit";
const PENDING_PREFIX = "pov:pending";
const LOCK_PREFIX = "pov:lock";
/** The relayer's record of a sent mint, under the chain and the first hash. */
const TX_PREFIX = "pov:tx";

/**
 * Two days, enough to outlive the day the key belongs to: the UTC date in the
 * key means an old counter is never read again, the TTL only removes it.
 */
const MINT_TTL_SECONDS = 2 * 24 * 60 * 60;

/**
 * Compare-and-delete: a release only removes the lock its token owns. Written
 * as a Lua script because nothing else in Redis reads and deletes in one
 * atomic step.
 */
export const RELEASE_PENDING_SCRIPT = `if redis.call("get", KEYS[1]) == ARGV[1] then
	return redis.call("del", KEYS[1])
end
return 0`;

/**
 * Single-use give-back, one atomic script like the pending lock's
 * compare-and-delete. The release counts only when it consumes its unit's
 * token (SREM), so the same handle released twice — or one built by hand —
 * changes nothing; and a release can never create or underflow a counter: it
 * decrements only an existing counter above zero, so a release whose day
 * rolled over, or without a matching consume, plants no key without a TTL.
 */
export const RELEASE_MINT_SCRIPT = `if redis.call("srem", KEYS[2], ARGV[1]) == 1 then
	local count = tonumber(redis.call("get", KEYS[1]) or "0")
	if count > 0 then
		return redis.call("decr", KEYS[1])
	end
end
return 0`;

/**
 * Take-or-refuse, atomically: the day's counter is created with its TTL (SET
 * NX EX, once), the take is counted (INCR), and a take above the limit is
 * given straight back (DECR) so refusals never count. An allowed take records
 * its unit's token in the day's set (SADD, kept at the same two-day TTL) —
 * the token `RELEASE_MINT_SCRIPT` consumes, once.
 */
export const CONSUME_MINT_SCRIPT = `redis.call("set", KEYS[1], "0", "ex", ARGV[1], "nx")
local count = redis.call("incr", KEYS[1])
if count > tonumber(ARGV[2]) then
	return {redis.call("decr", KEYS[1]), 0}
end
redis.call("sadd", KEYS[2], ARGV[3])
redis.call("expire", KEYS[2], ARGV[1])
return {count, 1}`;

export type UpstashAbuseStoreOptions = {
  /** Injectable clock, in milliseconds since the epoch, for tests. */
  now?: () => number;
};

/**
 * `AbuseStore` over Upstash Redis, shared by every serverless instance.
 *
 * Each operation is one atomic Redis step (GETDEL, SET with NX, or one of
 * the three Lua scripts — the fixed window of `@upstash/ratelimit`, the mint
 * take-or-refuse, the mint give-back), so concurrent requests can never both
 * win. Errors surface to the caller: abuse checks fail closed, so a Redis
 * outage stops the route instead of un-limiting it.
 */
export class UpstashAbuseStore implements AbuseStore {
  private readonly redis: Redis;
  private readonly now: () => number;
  /** One limiter per (limit, window) pair; an instance reuses its scripts. */
  private readonly limiters = new Map<string, Ratelimit>();

  constructor(redis: Redis, options: UpstashAbuseStoreOptions = {}) {
    this.redis = redis;
    this.now = options.now ?? Date.now;
  }

  async issueNonce(ttlSeconds: number): Promise<IssuedNonce> {
    requirePositiveInteger("ttlSeconds", ttlSeconds);
    // The clock is read once, before the round trip: the expiry reported is
    // the one Redis applies, even if the response arrives late.
    const nowMs = this.now();
    const nonce = randomToken();
    await this.redis.set(`${NONCE_PREFIX}:${nonce}`, "1", { ex: ttlSeconds });
    return { nonce, expiresAt: Math.floor(nowMs / 1000) + ttlSeconds };
  }

  async consumeNonce(nonce: string): Promise<boolean> {
    // Only a nonce this module issued is ever a key; a malformed value is
    // refused without a round trip.
    if (!TOKEN_PATTERN.test(nonce)) {
      return false;
    }
    // One command: atomic single use, exactly like the memory store's
    // synchronous read-and-delete.
    const value = await this.redis.getdel(`${NONCE_PREFIX}:${nonce}`);
    return value !== null;
  }

  async consumeQuota(key: string, limit: number, windowSeconds: number): Promise<QuotaDecision> {
    requireQuotaKey(key);
    requirePositiveInteger("limit", limit);
    requirePositiveInteger("windowSeconds", windowSeconds);
    const result = await this.limiterFor(limit, windowSeconds).limit(key);
    return {
      allowed: result.success,
      remaining: result.remaining,
      resetAt: Math.floor(result.reset / 1000),
    };
  }

  private limiterFor(limit: number, windowSeconds: number): Ratelimit {
    const cacheKey = `${limit}:${windowSeconds}`;
    let limiter = this.limiters.get(cacheKey);
    if (limiter === undefined) {
      limiter = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.fixedWindow(limit, `${windowSeconds} s`),
        prefix: QUOTA_PREFIX,
        // No fail-open timeout race and no per-instance deny cache: a Redis
        // failure must reach the route, and the shared counter is the truth.
        timeout: 0,
        ephemeralCache: false,
      });
      this.limiters.set(cacheKey, limiter);
    }
    return limiter;
  }

  async consumeMintQuota(chainId: number, limit: number): Promise<QuotaDecision & MintQuota> {
    requirePositiveInteger("chainId", chainId);
    requireNonNegativeInteger("limit", limit);
    // The clock is read once, before the round trip, so the day the call is
    // counted in is the day the visitor actually made it: a response that
    // arrives just after 00:00 UTC must not report a reset one day late.
    const nowMs = this.now();
    const day = utcDay(nowMs);
    const token = randomToken();
    // One atomic take-or-refuse: concurrent takes can never both win the last
    // unit, and a refused take is given straight back, so it never counts.
    const result = await this.redis.eval(
      CONSUME_MINT_SCRIPT,
      [mintKey(chainId, day), mintUnitKey(chainId, day)],
      [MINT_TTL_SECONDS, limit, token],
    );
    const [count = 0, allowed = 0] = result as [number, number];
    return {
      allowed: allowed === 1,
      remaining: Math.max(0, limit - count),
      resetAt: nextUtcMidnight(nowMs),
      // The handle of the taken unit. On refusal the token was never
      // stored, so releasing it is a no-op: nothing was taken.
      chainId,
      day,
      token,
    };
  }

  async releaseMintQuota(mint: MintQuota): Promise<void> {
    requirePositiveInteger("chainId", mint.chainId);
    requireUtcDay(mint.day);
    // Single-use: only the take's own token can give the unit back, and the
    // counter is only decremented while above zero.
    await this.redis.eval(
      RELEASE_MINT_SCRIPT,
      [mintKey(mint.chainId, mint.day), mintUnitKey(mint.chainId, mint.day)],
      [mint.token],
    );
  }

  async acquirePending(
    wallet: string,
    chainId: number,
    ttlSeconds: number,
  ): Promise<PendingClaim | null> {
    requireWallet(wallet);
    requirePositiveInteger("chainId", chainId);
    requirePositiveInteger("ttlSeconds", ttlSeconds);
    const token = randomToken();
    // One command: SET with NX and EX, so only one of two concurrent claims
    // can create the lock, and it cannot outlive its TTL.
    const created = await this.redis.set(pendingKey(wallet, chainId), token, {
      ex: ttlSeconds,
      nx: true,
    });
    return created === "OK" ? { wallet: wallet.toLowerCase(), chainId, token } : null;
  }

  async releasePending(pending: PendingClaim): Promise<void> {
    requireWallet(pending.wallet);
    requirePositiveInteger("chainId", pending.chainId);
    // Compare-and-delete: a late release leaves a re-acquired lock alone.
    await this.redis.eval(
      RELEASE_PENDING_SCRIPT,
      [pendingKey(pending.wallet, pending.chainId)],
      [pending.token],
    );
  }

  async acquireLock(name: string, ttlSeconds: number): Promise<LockHandle | null> {
    requireLockName(name);
    requirePositiveInteger("ttlSeconds", ttlSeconds);
    const token = randomToken();
    // SET with NX and EX, like the pending lock: one winner, and a holder
    // that dies mid-send cannot block the queue past the TTL.
    const created = await this.redis.set(lockKey(name), token, { ex: ttlSeconds, nx: true });
    return created === "OK" ? { name, token } : null;
  }

  async releaseLock(lock: LockHandle): Promise<void> {
    requireLockName(lock.name);
    // The same compare-and-delete as the pending lock: only the owner's token.
    await this.redis.eval(RELEASE_PENDING_SCRIPT, [lockKey(lock.name)], [lock.token]);
  }

  async saveMintRecord(
    chainId: number,
    txHash: string,
    record: MintRecord,
    ttlSeconds: number,
  ): Promise<void> {
    requirePositiveInteger("chainId", chainId);
    requireTxHash(txHash);
    requirePositiveInteger("ttlSeconds", ttlSeconds);
    await this.redis.set(txKey(chainId, txHash), JSON.stringify(record), { ex: ttlSeconds });
  }

  async loadMintRecord(chainId: number, txHash: string): Promise<MintRecord | null> {
    requirePositiveInteger("chainId", chainId);
    requireTxHash(txHash);
    const value = await this.redis.get(txKey(chainId, txHash));
    return value === null ? null : parseMintRecord(value);
  }

  async takeMintRecord(chainId: number, txHash: string): Promise<MintRecord | null> {
    requirePositiveInteger("chainId", chainId);
    requireTxHash(txHash);
    // GETDEL: one command, so of two callers racing for the same record
    // exactly one receives it.
    const value = await this.redis.getdel(txKey(chainId, txHash));
    return value === null ? null : parseMintRecord(value);
  }
}

function lockKey(name: string): string {
  return `${LOCK_PREFIX}:${name}`;
}

function txKey(chainId: number, txHash: string): string {
  return `${TX_PREFIX}:${chainId}:${txHash}`;
}

function pendingKey(wallet: string, chainId: number): string {
  return `${PENDING_PREFIX}:${wallet.toLowerCase()}:${chainId}`;
}

function mintKey(chainId: number, day: string): string {
  return `${MINT_PREFIX}:${chainId}:${day}`;
}

function mintUnitKey(chainId: number, day: string): string {
  return `${MINT_UNIT_PREFIX}:${chainId}:${day}`;
}
