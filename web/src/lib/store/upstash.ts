import { Ratelimit } from "@upstash/ratelimit";
import type { Redis } from "@upstash/redis";
import {
  nextUtcMidnight,
  randomToken,
  requireNonNegativeInteger,
  requirePositiveInteger,
  requireQuotaKey,
  requireUtcDay,
  requireWallet,
  TOKEN_PATTERN,
  utcDay,
} from "./shared";
import type { AbuseStore, IssuedNonce, MintQuota, PendingClaim, QuotaDecision } from "./types";

/** Key prefixes, one capability each, so the key spaces cannot overlap. */
const QUOTA_PREFIX = "pov:quota";
const NONCE_PREFIX = "pov:nonce";
const MINT_PREFIX = "pov:mint";
const PENDING_PREFIX = "pov:pending";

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
 * Decrement-only: a release must never create a counter. A bare DECR on a
 * missing key — a release whose day rolled over, or one without a matching
 * consume — would plant it at -1 with no TTL, and the next consume's SET NX
 * could then never install the TTL: the counter would stay in Redis forever
 * and that day would allow one mint over its cap. One atomic script, like
 * the pending lock's compare-and-delete.
 */
export const RELEASE_MINT_SCRIPT = `if redis.call("exists", KEYS[1]) == 1 then
	return redis.call("decr", KEYS[1])
end
return 0`;

export type UpstashAbuseStoreOptions = {
  /** Injectable clock, in milliseconds since the epoch, for tests. */
  now?: () => number;
};

/**
 * `AbuseStore` over Upstash Redis, shared by every serverless instance.
 *
 * Each operation is one atomic Redis step (GETDEL, SET with NX, INCR, or the
 * fixed-window script of `@upstash/ratelimit`), so concurrent requests can
 * never both win. Errors surface to the caller: abuse checks fail closed, so
 * a Redis outage stops the route instead of un-limiting it.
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
    const key = mintKey(chainId, day);
    // SET with NX and EX creates the day's counter and its TTL in one atomic
    // command, so a crash can never leave a counter without a TTL; INCR is
    // atomic on its own, and the UTC date in the key makes the day roll over.
    const results = await this.redis
      .pipeline()
      .set(key, "0", { ex: MINT_TTL_SECONDS, nx: true })
      .incr(key)
      .exec();
    const count = results[1] ?? 0;
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetAt: nextUtcMidnight(nowMs),
      // The handle of the taken unit: a release may only give this day's
      // counter its unit back, never whatever day the release lands on.
      chainId,
      day,
    };
  }

  async releaseMintQuota(mint: MintQuota): Promise<void> {
    requirePositiveInteger("chainId", mint.chainId);
    requireUtcDay(mint.day);
    // Decrement-only, so a release whose day rolled over — or one without a
    // matching consume — can never plant a counter without a TTL.
    await this.redis.eval(RELEASE_MINT_SCRIPT, [mintKey(mint.chainId, mint.day)], []);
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
}

function pendingKey(wallet: string, chainId: number): string {
  return `${PENDING_PREFIX}:${wallet.toLowerCase()}:${chainId}`;
}

function mintKey(chainId: number, day: string): string {
  return `${MINT_PREFIX}:${chainId}:${day}`;
}
