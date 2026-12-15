/**
 * The abuse-protection starting values of `docs/PLAN.md` §6, in one module so
 * they can be tuned without touching the routes. The relayer contract enforces
 * the same daily cap on-chain (`setDailyCap`); these numbers are the server's
 * first line, and the contract is the last word.
 */
export const CLAIM_ABUSE_LIMITS = {
  /** Claim requests allowed per IP address per hour. */
  perIpPerHour: 3,
  /** Pending claims allowed at once, per wallet and chain. */
  pendingPerWalletAndChain: 1,
  /** Mints counted per chain per UTC day. */
  perChainPerDay: 100,
} as const;

/**
 * How long an issued nonce stays consumable: long enough to connect a wallet,
 * sign and submit, short enough that a leaked nonce is worthless quickly.
 */
export const NONCE_TTL_SECONDS = 600;

/**
 * How long a crashed claim flow can keep a wallet's pending lock; a healthy
 * flow releases it within seconds.
 */
export const PENDING_TTL_SECONDS = 300;
