import type { Address, Hex } from "viem";

/**
 * The EIP-712 message a visitor signs to claim their Proof of Visit, shared by
 * the claim API (which verifies it) and the claim card (which asks the wallet
 * to sign it). Nothing here is secret and nothing here names a chain: the
 * chain id and the contract address come from the registry entry of the chain
 * being claimed, and sit in the domain so a signature for one chain's contract
 * is worthless on any other.
 */

export const CLAIM_DOMAIN_NAME = "ProofOfVisit";
export const CLAIM_DOMAIN_VERSION = "1";

export const CLAIM_TYPES = {
  Claim: [
    { name: "wallet", type: "address" },
    { name: "nonce", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** What the claim card needs to ask the wallet for the signature. */
export type ClaimTypedData = {
  domain: {
    name: typeof CLAIM_DOMAIN_NAME;
    version: typeof CLAIM_DOMAIN_VERSION;
    chainId: number;
    verifyingContract: Address;
  };
  types: typeof CLAIM_TYPES;
  primaryType: "Claim";
  message: { wallet: Address; nonce: Hex; deadline: bigint };
};

export function claimTypedData(parameters: {
  chainId: number;
  contract: Address;
  wallet: Address;
  /** The `bytes32` nonce the nonce endpoint returned. */
  nonce: Hex;
  /** Unix seconds, as the nonce endpoint returned it. */
  deadline: number;
}): ClaimTypedData {
  return {
    domain: {
      name: CLAIM_DOMAIN_NAME,
      version: CLAIM_DOMAIN_VERSION,
      chainId: parameters.chainId,
      verifyingContract: parameters.contract,
    },
    types: CLAIM_TYPES,
    primaryType: "Claim",
    message: {
      wallet: parameters.wallet,
      nonce: parameters.nonce,
      deadline: BigInt(parameters.deadline),
    },
  };
}

/** `0x` + 32 zero hex characters + the store's 32-character token. */
const NONCE_BYTES32_PATTERN = /^0x0{32}([0-9a-f]{32})$/;

/** The store's 128-bit nonce token, left-padded to the `bytes32` the message signs. */
export function nonceToBytes32(token: string): Hex {
  return `0x${token.padStart(64, "0")}`;
}

/**
 * The store token inside a `bytes32` nonce this server issued, or `null` for
 * any other value (a different width, upper-case hex, a made-up number). The
 * strictness is deliberate: one token has exactly one spelling.
 */
export function nonceFromBytes32(value: string): string | null {
  return NONCE_BYTES32_PATTERN.exec(value)?.[1] ?? null;
}
