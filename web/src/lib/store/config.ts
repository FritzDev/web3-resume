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
  /**
   * Nonce requests allowed per IP address per hour. A visitor needs one nonce
   * per claim attempt, so this is wider than `perIpPerHour`; it bounds what an
   * IP can ask of Turnstile's siteverify and of the store.
   */
  noncePerIpPerHour: 10,
  /**
   * Status polls allowed per IP address per hour. A claim is polled every
   * couple of seconds for a minute or so; this bounds what an IP can ask of the
   * RPC endpoint, which every poll of an unsettled mint reaches.
   */
  statusPerIpPerHour: 300,
} as const;

/**
 * The contact form's per-IP limit, on the same store. A real visitor sends one
 * message, maybe a second after a typo; this stops a script from filling the
 * inbox and from spending the email provider's quota.
 */
export const CONTACT_ABUSE_LIMITS = {
  /** Messages accepted per IP address per hour (the honeypot never counts). */
  perIpPerHour: 5,
} as const;

/** The fixed window of the per-IP limits, in seconds. */
export const IP_WINDOW_SECONDS = 3600;

/**
 * What a claim refused for a pending claim tells the visitor to wait: a
 * healthy claim settles within seconds, far below `PENDING_TTL_SECONDS`, which
 * only frees a crashed flow.
 */
export const PENDING_RETRY_SECONDS = 30;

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

/**
 * How long the relayer remembers a sent mint, so the status endpoint can free
 * the wallet's lock when it settles. Far above any healthy confirmation time;
 * a record that outlives its mint's lock only costs a few bytes until it goes.
 */
export const MINT_RECORD_TTL_SECONDS = 3600;
