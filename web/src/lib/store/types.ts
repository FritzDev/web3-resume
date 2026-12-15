/**
 * Nonces and abuse limits for the claim and contact routes, enforced on the
 * server only and shared by every serverless instance of it.
 *
 * This interface is what the routes see; `memory.ts` and `upstash.ts` are the
 * two interchangeable implementations (tests and local dev, and production).
 * Nothing here may be imported from a client component: every check the store
 * enforces must stay on the server (or in the contract), and the store holds
 * nothing the browser should ever see.
 */

/** A single-use nonce the visitor signs and the server consumes once. */
export type IssuedNonce = {
  /** Opaque random value, 32 lowercase hex characters. */
  nonce: string;
  /** Unix seconds after which `consumeNonce` refuses the nonce. */
  expiresAt: number;
};

/** The outcome of taking one unit from a limited allowance. */
export type QuotaDecision = {
  /** Whether the call was inside the limit. */
  allowed: boolean;
  /** Units left in the current window, never below zero. */
  remaining: number;
  /** Unix seconds when the allowance resets. */
  resetAt: number;
};

/**
 * Ownership handle of the per-wallet-and-chain pending lock. Passing it back
 * to `releasePending` is the only way to unlock, so a late reply cannot
 * remove a lock a newer claim flow has already re-acquired.
 */
export type PendingClaim = {
  wallet: string;
  chainId: number;
  /** Random token stored with the lock; the browser never sees it. */
  token: string;
};

/**
 * Ownership handle of one unit taken from a chain's daily mint allowance,
 * like `PendingClaim` for the pending lock. Passing it back to
 * `releaseMintQuota` is the only way to give the unit back, and it works
 * exactly once: the release consumes the handle's token, so a second release
 * of the same handle — or one built by hand — changes nothing. The day is the
 * one the take was counted in, never whatever day the release lands on; a
 * handle from a refused take holds no unit at all.
 */
export type MintQuota = {
  chainId: number;
  /** The UTC calendar day (`YYYY-MM-DD`) the unit was counted in. */
  day: string;
  /** Random token of this taken unit; the browser never sees it. */
  token: string;
};

export interface AbuseStore {
  /** Issue a nonce that stays consumable for `ttlSeconds`. */
  issueNonce(ttlSeconds: number): Promise<IssuedNonce>;

  /**
   * Consume a nonce. `true` exactly once per issued nonce: the consume is a
   * single atomic step, so concurrent calls can never both win.
   */
  consumeNonce(nonce: string): Promise<boolean>;

  /**
   * Take one unit from a fixed window: at most `limit` units per
   * `windowSeconds`, counted per `key` across every serverless instance. The
   * windows are aligned to the wall clock, so the reset time a visitor is told
   * never depends on when they arrived.
   */
  consumeQuota(key: string, limit: number, windowSeconds: number): Promise<QuotaDecision>;

  /**
   * Take one unit from a chain's daily mint allowance, which resets at 00:00
   * UTC. The contract holds the same cap (`setDailyCap`, counted per UTC day):
   * this count stops offering claims first, the contract is the last word. A
   * `limit` of 0 pauses claims. A refused take never counts and holds no
   * unit; an allowed one carries its `MintQuota` handle, for
   * `releaseMintQuota` if the mint turns out not to happen.
   */
  consumeMintQuota(chainId: number, limit: number): Promise<QuotaDecision & MintQuota>;

  /**
   * Give back one unit of the chain's daily mint allowance after a taken unit
   * turned out not to be used — the mint was never sent or its transaction
   * reverted — so failed mints cannot spend the day's count. Pass the
   * `MintQuota` the paired consume returned: the release consumes the
   * handle's token, so it works exactly once and a release after midnight,
   * or without a matching consume, touches nothing. The contract's own cap
   * remains the last word either way.
   */
  releaseMintQuota(mint: MintQuota): Promise<void>;

  /**
   * Acquire the pending lock for a wallet and chain, or `null` when a claim
   * is already pending. The lock expires after `ttlSeconds`, so a crashed flow
   * cannot hold the wallet hostage.
   */
  acquirePending(wallet: string, chainId: number, ttlSeconds: number): Promise<PendingClaim | null>;

  /** Release the pending lock; a handle that no longer owns it is ignored. */
  releasePending(pending: PendingClaim): Promise<void>;
}
