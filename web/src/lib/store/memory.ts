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
  /** Chain id → UTC day → the day's mint count. */
  private readonly daily = new Map<number, Map<string, number>>();
  /** Chain id → UTC day → the tokens of the day's taken, unreleased units. */
  private readonly mintUnits = new Map<number, Map<string, Set<string>>>();
  /** `${wallet}:${chainId}` → the holder's token and expiry, Unix seconds. */
  private readonly pending = new Map<string, { token: string; expiresAt: number }>();

  /** Lock name → the holder's token and expiry, Unix milliseconds. */
  private readonly locks = new Map<string, { token: string; expiresAtMs: number }>();
  /** `${chainId}:${txHash}` → the record, as the JSON Redis would hold, and its expiry. */
  private readonly records = new Map<string, { json: string; expiresAtMs: number }>();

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

  async consumeMintQuota(chainId: number, limit: number): Promise<QuotaDecision & MintQuota> {
    requirePositiveInteger("chainId", chainId);
    requireNonNegativeInteger("limit", limit);
    const nowMs = this.now();
    const day = utcDay(nowMs);
    const token = randomToken();
    const days = this.daysFor(chainId);
    const count = (days.get(day) ?? 0) + 1;
    if (count > limit) {
      // A refused take never counts and holds no unit to give back: the
      // token is never recorded, so releasing this handle is a no-op.
      return {
        allowed: false,
        remaining: 0,
        resetAt: nextUtcMidnight(nowMs),
        chainId,
        day,
        token,
      };
    }
    days.set(day, count);
    this.unitsFor(chainId, day).add(token);
    return {
      allowed: true,
      remaining: Math.max(0, limit - count),
      resetAt: nextUtcMidnight(nowMs),
      // The handle of the taken unit, like the Upstash set's token.
      chainId,
      day,
      token,
    };
  }

  async releaseMintQuota(mint: MintQuota): Promise<void> {
    requirePositiveInteger("chainId", mint.chainId);
    requireUtcDay(mint.day);
    // Single-use: only the take's own token can give the unit back, and the
    // day's counter is only decremented while above zero. A release whose
    // day rolled over, or without a matching consume, touches nothing.
    const units = this.mintUnits.get(mint.chainId)?.get(mint.day);
    if (units === undefined || !units.delete(mint.token)) {
      return;
    }
    const days = this.daily.get(mint.chainId);
    const count = days?.get(mint.day) ?? 0;
    if (days !== undefined && count > 0) {
      days.set(mint.day, count - 1);
    }
  }

  /** The chain's per-day counters, created on first use. */
  private daysFor(chainId: number): Map<string, number> {
    let days = this.daily.get(chainId);
    if (days === undefined) {
      days = new Map();
      this.daily.set(chainId, days);
    }
    return days;
  }

  /** The day's taken-unit tokens, created on first use. */
  private unitsFor(chainId: number, day: string): Set<string> {
    let days = this.mintUnits.get(chainId);
    if (days === undefined) {
      days = new Map();
      this.mintUnits.set(chainId, days);
    }
    let units = days.get(day);
    if (units === undefined) {
      units = new Set();
      days.set(day, units);
    }
    return units;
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

  async acquireLock(name: string, ttlSeconds: number): Promise<LockHandle | null> {
    requireLockName(name);
    requirePositiveInteger("ttlSeconds", ttlSeconds);
    const nowMs = this.now();
    const held = this.locks.get(name);
    if (held !== undefined && held.expiresAtMs > nowMs) {
      return null;
    }
    const token = randomToken();
    this.locks.set(name, { token, expiresAtMs: nowMs + ttlSeconds * 1000 });
    return { name, token };
  }

  async releaseLock(lock: LockHandle): Promise<void> {
    requireLockName(lock.name);
    // Only the holder's own token frees it: an expired lock a newer holder has
    // taken since stays theirs.
    if (this.locks.get(lock.name)?.token === lock.token) {
      this.locks.delete(lock.name);
    }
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
    // Serialised like the Redis value, so a caller can never mutate what is stored.
    this.records.set(recordKey(chainId, txHash), {
      json: JSON.stringify(record),
      expiresAtMs: this.now() + ttlSeconds * 1000,
    });
  }

  async loadMintRecord(chainId: number, txHash: string): Promise<MintRecord | null> {
    return this.readRecord(chainId, txHash, false);
  }

  async takeMintRecord(chainId: number, txHash: string): Promise<MintRecord | null> {
    return this.readRecord(chainId, txHash, true);
  }

  private readRecord(chainId: number, txHash: string, remove: boolean): MintRecord | null {
    requirePositiveInteger("chainId", chainId);
    requireTxHash(txHash);
    const key = recordKey(chainId, txHash);
    const entry = this.records.get(key);
    if (entry === undefined || entry.expiresAtMs <= this.now()) {
      this.records.delete(key);
      return null;
    }
    if (remove) {
      this.records.delete(key);
    }
    return parseMintRecord(entry.json);
  }
}

function recordKey(chainId: number, txHash: string): string {
  return `${chainId}:${txHash}`;
}

function pendingKey(wallet: string, chainId: number): string {
  return `${wallet.toLowerCase()}:${chainId}`;
}
