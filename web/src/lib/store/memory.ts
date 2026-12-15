import {
  nextUtcMidnight,
  randomToken,
  requireNonNegativeInteger,
  requirePositiveInteger,
  requireQuotaKey,
  requireWallet,
  TOKEN_PATTERN,
  utcDay,
} from "./shared";
import type { AbuseStore, IssuedNonce, PendingClaim, QuotaDecision } from "./types";

export type MemoryAbuseStoreOptions = {
  /**
   * Injectable clock, in milliseconds since the epoch, so tests can cross a
   * window boundary or UTC midnight without waiting.
   */
  now?: () => number;
};

/**
 * In-memory `AbuseStore` for tests and local development without Upstash.
 *
 * The limits hold per process only: on serverless hosting every instance
 * counts for itself, which is why production uses `UpstashAbuseStore`.
 *
 * Every read-modify-write step below is synchronous — no `await` between
 * reading and writing — so concurrent calls, however they interleave on the
 * event loop, cannot observe a half-finished step. That is the same guarantee
 * the Upstash implementation gets from single atomic commands.
 */
export class MemoryAbuseStore implements AbuseStore {
  private readonly now: () => number;
  /** Nonce → expiry, Unix seconds. Expired leftovers are dropped on issue. */
  private readonly nonces = new Map<string, number>();
  /** `${key}:${windowMs}` → the count of the window's current bucket. */
  private readonly quotas = new Map<string, { bucket: number; count: number }>();
  /** Chain id → the count of the current UTC day. */
  private readonly daily = new Map<number, { day: string; count: number }>();
  /** `${wallet}:${chainId}` → the holder's token and expiry, Unix seconds. */
  private readonly pending = new Map<string, { token: string; expiresAt: number }>();

  constructor(options: MemoryAbuseStoreOptions = {}) {
    this.now = options.now ?? Date.now;
  }

  async issueNonce(ttlSeconds: number): Promise<IssuedNonce> {
    requirePositiveInteger("ttlSeconds", ttlSeconds);
    const nowMs = this.now();
    for (const [nonce, expiresAt] of this.nonces) {
      if (expiresAt <= Math.floor(nowMs / 1000)) {
        this.nonces.delete(nonce);
      }
    }
    const nonce = randomToken();
    const expiresAt = Math.floor(nowMs / 1000) + ttlSeconds;
    this.nonces.set(nonce, expiresAt);
    return { nonce, expiresAt };
  }

  async consumeNonce(nonce: string): Promise<boolean> {
    // Only a nonce this module issued is ever a key.
    if (!TOKEN_PATTERN.test(nonce)) {
      return false;
    }
    const expiresAt = this.nonces.get(nonce);
    if (expiresAt === undefined) {
      return false;
    }
    this.nonces.delete(nonce);
    return expiresAt > this.now() / 1000;
  }

  async consumeQuota(key: string, limit: number, windowSeconds: number): Promise<QuotaDecision> {
    requireQuotaKey(key);
    requirePositiveInteger("limit", limit);
    requirePositiveInteger("windowSeconds", windowSeconds);
    const nowMs = this.now();
    const windowMs = windowSeconds * 1000;
    const bucket = Math.floor(nowMs / windowMs);
    const mapKey = `${key}:${windowMs}`;
    const entry = this.quotas.get(mapKey);
    const count = entry === undefined || entry.bucket !== bucket ? 1 : entry.count + 1;
    this.quotas.set(mapKey, { bucket, count });
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetAt: ((bucket + 1) * windowMs) / 1000,
    };
  }

  async consumeMintQuota(chainId: number, limit: number): Promise<QuotaDecision> {
    requirePositiveInteger("chainId", chainId);
    requireNonNegativeInteger("limit", limit);
    const nowMs = this.now();
    const day = utcDay(nowMs);
    const entry = this.daily.get(chainId);
    const count = entry === undefined || entry.day !== day ? 1 : entry.count + 1;
    this.daily.set(chainId, { day, count });
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetAt: nextUtcMidnight(nowMs),
    };
  }

  async releaseMintQuota(chainId: number): Promise<void> {
    requirePositiveInteger("chainId", chainId);
    // The same day key as `consumeMintQuota`, and DECR's semantics: a chain
    // with no counter for the day starts from zero, like a missing Redis key.
    const day = utcDay(this.now());
    const entry = this.daily.get(chainId);
    const current = entry === undefined || entry.day !== day ? 0 : entry.count;
    this.daily.set(chainId, { day, count: current - 1 });
  }

  async acquirePending(
    wallet: string,
    chainId: number,
    ttlSeconds: number,
  ): Promise<PendingClaim | null> {
    requireWallet(wallet);
    requirePositiveInteger("chainId", chainId);
    requirePositiveInteger("ttlSeconds", ttlSeconds);
    const nowSeconds = Math.floor(this.now() / 1000);
    const key = pendingKey(wallet, chainId);
    const held = this.pending.get(key);
    if (held !== undefined && held.expiresAt > nowSeconds) {
      return null;
    }
    const token = randomToken();
    this.pending.set(key, { token, expiresAt: nowSeconds + ttlSeconds });
    return { wallet: wallet.toLowerCase(), chainId, token };
  }

  async releasePending(pending: PendingClaim): Promise<void> {
    requireWallet(pending.wallet);
    requirePositiveInteger("chainId", pending.chainId);
    const held = this.pending.get(pendingKey(pending.wallet, pending.chainId));
    // A handle whose lock expired and was re-acquired no longer matches: the
    // newer flow keeps its lock.
    if (held?.token === pending.token) {
      this.pending.delete(pendingKey(pending.wallet, pending.chainId));
    }
  }
}

function pendingKey(wallet: string, chainId: number): string {
  return `${wallet.toLowerCase()}:${chainId}`;
}
