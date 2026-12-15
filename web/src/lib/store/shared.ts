import { randomBytes } from "node:crypto";

/**
 * Guards and time helpers shared by both `AbuseStore` implementations. The
 * guards make a route bug fail loudly instead of silently miscounting, and
 * they keep client-supplied strings out of storage keys: a wallet is an
 * address, a nonce is one we issued ourselves.
 */

/** Same shape as the address checks in `env.ts`, applied to signer wallets. */
export const WALLET_PATTERN = /^0x[0-9a-fA-F]{40}$/;

/** Nonces and lock tokens are issued by this module only: 128 random bits. */
export const TOKEN_PATTERN = /^[0-9a-f]{32}$/;

function requireIntegerAtLeast(name: string, value: number, minimum: number): void {
  if (!Number.isInteger(value) || value < minimum) {
    throw new RangeError(`${name} must be an integer of at least ${minimum}`);
  }
}

export function requirePositiveInteger(name: string, value: number): void {
  requireIntegerAtLeast(name, value, 1);
}

/** A limit of 0 is meaningful only for the daily mint cap, where it pauses claims. */
export function requireNonNegativeInteger(name: string, value: number): void {
  requireIntegerAtLeast(name, value, 0);
}

export function requireWallet(wallet: string): void {
  if (!WALLET_PATTERN.test(wallet)) {
    throw new RangeError("wallet must be a 0x-prefixed 40-hex-character address");
  }
}

export function requireQuotaKey(key: string): void {
  if (typeof key !== "string" || key.trim() === "") {
    throw new RangeError("quota key must be a non-empty string");
  }
}

/** 128 random bits as lowercase hex: a nonce or a lock token. */
export function randomToken(): string {
  return randomBytes(16).toString("hex");
}

/** The UTC calendar day of a timestamp, `YYYY-MM-DD`, for day-scoped keys. */
export function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** The shape `utcDay` produces, and the only day a `MintQuota` may carry. */
const UTC_DAY_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export function requireUtcDay(day: string): void {
  if (typeof day !== "string" || !UTC_DAY_PATTERN.test(day)) {
    throw new RangeError("day must be a UTC calendar day in YYYY-MM-DD form");
  }
}

/** Unix seconds of the next 00:00 UTC. */
export function nextUtcMidnight(nowMs: number): number {
  const now = new Date(nowMs);
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) / 1000;
}
