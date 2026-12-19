/**
 * The error codes of the claim API, one per state of the claim card
 * (`design-kit/docs/SPEC.md` §4), and the HTTP status each travels with. The
 * body of an error carries the code and nothing else (plus `retryAfter` for a
 * limit the visitor can wait out): no message, no stack, no upstream detail.
 */
export const CLAIM_ERROR_STATUS = {
  already_claimed: 409,
  rate_limited: 429,
  daily_limit: 429,
  invalid_signature: 400,
  expired: 400,
  unsupported_chain: 400,
  bot_check_failed: 403,
  error: 500,
} as const;

export type ClaimErrorCode = keyof typeof CLAIM_ERROR_STATUS;

export type ClaimErrorBody = {
  error: ClaimErrorCode;
  /** Seconds until the visitor may try again; only on `rate_limited`. */
  retryAfter?: number;
};
