import { getAddress, isAddress } from "viem";
import { z } from "zod";
import { nonceFromBytes32 } from "./typed-data";

/**
 * Zod schemas of the two request bodies. `strictObject` refuses unknown keys,
 * and each field is shaped tightly so nothing odd reaches a storage key, an
 * RPC call or a log line.
 */

/** An address in any valid spelling, normalised to its EIP-55 checksum form. */
const address = z
  .string()
  .max(42)
  .refine((value) => isAddress(value, { strict: true }), "must be a valid address")
  .transform((value) => getAddress(value));

const chainId = z.int().positive();

/** A `bytes32` nonce this server issued, lower-case only. */
const nonce = z
  .string()
  .max(66)
  .refine((value) => nonceFromBytes32(value) !== null, "must be a nonce this server issued")
  .transform((value) => value as `0x${string}`);

/** Long enough for an ERC-6492 wrapped smart-wallet signature, and no more. */
const signature = z
  .string()
  .max(16_384)
  .regex(/^0x(?:[0-9a-fA-F]{2})+$/, "must be 0x-prefixed hex bytes")
  .transform((value) => value as `0x${string}`);

/** Cloudflare caps a Turnstile token at 2048 characters. */
const turnstileToken = z.string().min(1).max(2048);

export const nonceBodySchema = z.strictObject({
  address,
  chainId,
  turnstileToken,
});

export const claimBodySchema = z.strictObject({
  address,
  chainId,
  nonce,
  deadline: z.int().positive(),
  signature,
});

export type NonceBody = z.infer<typeof nonceBodySchema>;
export type ClaimBody = z.infer<typeof claimBodySchema>;

/**
 * The query of `GET /api/pov/status`. Both fields arrive as strings and are
 * matched by pattern before any conversion: a chain id is plain digits, and a
 * hash is 32 bytes of hex, normalised to the lower case the store keys by.
 */
export const statusQuerySchema = z.object({
  chainId: z
    .string()
    .regex(/^[1-9][0-9]{0,15}$/)
    .transform(Number)
    .pipe(z.int().positive()),
  txHash: z
    .string()
    .regex(/^0x[0-9a-fA-F]{64}$/)
    .transform((value) => value.toLowerCase() as `0x${string}`),
});

export type StatusQuery = z.infer<typeof statusQuerySchema>;
