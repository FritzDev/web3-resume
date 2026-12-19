import type { Address, Hex } from "viem";

/**
 * What the claim route hands a verified claim to. The relayer (its own issue)
 * implements it: it sends the `mint(to)` transaction from the minter wallet
 * and queues it so the wallet's nonce never collides. The route never sees the
 * relayer key, and the contract stays the last word on every limit.
 */
export interface ClaimMinter {
  /** Send the mint for `wallet` on `chainId`; resolves with the transaction hash. */
  mint(request: { chainId: number; wallet: Address }): Promise<{ txHash: Hex }>;
}

export type ClaimMintErrorCode = "already_claimed" | "daily_limit" | "error";

/**
 * How a minter reports a mint that did not happen. The code maps to the API's
 * error of the same name; the message is for logs only and never reaches the
 * visitor.
 */
export class ClaimMintError extends Error {
  readonly code: ClaimMintErrorCode;

  constructor(code: ClaimMintErrorCode, message = "The mint did not happen") {
    super(message);
    this.name = "ClaimMintError";
    this.code = code;
  }
}

/** Stands in until the relayer exists: every claim ends in a plain `error`. */
export const unconfiguredMinter: ClaimMinter = {
  async mint() {
    throw new ClaimMintError("error", "No relayer is configured");
  },
};
