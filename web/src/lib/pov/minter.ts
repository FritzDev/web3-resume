import type { Address, Hex } from "viem";

/**
 * What the claim route hands a verified claim to. The relayer implements it: it
 * sends the `mint(to)` transaction from the minter wallet and queues it so the
 * wallet's nonce never collides. The route never sees the relayer key, and the
 * contract stays the last word on every limit.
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

/** Where a mint transaction stands, as the chain reports it. */
export type MintTxState =
  /** In the node's pool, not yet in a block. */
  | { state: "pending" }
  /** Neither mined nor in the pool: not sent, dropped, or the node has not heard of it yet. */
  | { state: "unknown" }
  /** Mined and reverted: the mint did not happen. */
  | { state: "reverted" }
  /** Mined, but not a mint the relayer sent: nothing the status endpoint may speak about. */
  | { state: "foreign" }
  /** Mined, with the `Transfer` that minted `tokenId`. */
  | { state: "confirmed"; tokenId: bigint };

/** What the status endpoint asks the relayer about a transaction it sent. */
export interface MintTracker {
  /** The state of a transaction, read from the chain. Rejects when the chain cannot be reached. */
  inspect(chainId: number, txHash: Hex): Promise<MintTxState>;
  /**
   * Send the same mint again under the same account nonce at a higher fee, to
   * replace a transaction stuck in the pool; resolves with the new hash.
   */
  speedUp(chainId: number, txHash: Hex): Promise<Hex>;
}

/** Stands in when no relayer key is configured: every claim ends in a plain `error`. */
export const unconfiguredMinter: ClaimMinter = {
  async mint() {
    throw new ClaimMintError("error", "No relayer is configured");
  },
};

/** The tracker of a process without a relayer: it has sent nothing, so it knows nothing. */
export const unconfiguredTracker: MintTracker = {
  async inspect() {
    return { state: "unknown" };
  },
  async speedUp() {
    throw new Error("No relayer is configured");
  },
};
