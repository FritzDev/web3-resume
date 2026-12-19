import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  type Hex,
  http,
  type Log,
  type PrivateKeyAccount,
  parseAbi,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
} from "viem";
import { toViemChain } from "@/lib/chains";
import type { ServerPovChain } from "@/lib/chains/registry";

/**
 * The relayer's reads and writes on one chain, behind an interface so the
 * relayer's queueing, retry and alert logic is a plain unit test with a fake
 * chain, and the viem implementation below is exercised against a real node
 * (Anvil) by the integration test.
 *
 * The ABI is the part of `ProofOfVisit` the relayer uses. The integration test
 * runs it against the compiled contract, so a drift fails there.
 */
export const RELAYER_ABI = parseAbi([
  "function mint(address to) returns (uint256 tokenId)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
  "error AlreadyClaimed(address wallet)",
  "error DailyCapExceeded(uint256 cap)",
  "error ZeroMintRecipient()",
]);

/** The fee fields of a transaction: EIP-1559 on most chains, a flat price on the others. */
export type Fees = {
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
  gasPrice?: bigint;
};

export type RelayerTransaction = Fees & {
  from: Address;
  nonce: number;
  to: Address;
  input: Hex;
  gas: bigint;
};

export type RelayerReceipt = {
  status: "success" | "reverted";
  from: Address;
  to: Address | null;
  logs: readonly Log[];
};

/** The chain refused the mint when simulating it: the contract's own error name. */
export class MintRevertedError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super("The mint reverted");
    this.name = "MintRevertedError";
    this.reason = reason;
  }
}

/**
 * Two transactions met on one account nonce, or a replacement was priced too
 * low: re-reading the nonce and bumping the fee can fix it, so it is retried.
 */
export class SendRaceError extends Error {
  constructor() {
    super("The transaction collided with another on the account nonce");
    this.name = "SendRaceError";
  }
}

export interface RelayerChainClient {
  getBalance(address: Address): Promise<bigint>;
  /** Simulates `mint(wallet)` as the relayer; rejects with `MintRevertedError` when it would revert. */
  estimateMintGas(contract: Address, wallet: Address): Promise<bigint>;
  /**
   * Sends `mint(wallet)` under the account's next nonce (pending transactions
   * included), its fees raised by `bumpPercent`. Rejects with `SendRaceError`
   * when the node reports a nonce or replacement conflict.
   */
  sendMint(request: {
    contract: Address;
    wallet: Address;
    gas: bigint;
    bumpPercent: number;
  }): Promise<Hex>;
  getTransaction(hash: Hex): Promise<RelayerTransaction | null>;
  getReceipt(hash: Hex): Promise<RelayerReceipt | null>;
  /** Sends `transaction` again under its own nonce with its fees raised by `bumpPercent`. */
  replaceTransaction(transaction: RelayerTransaction, bumpPercent: number): Promise<Hex>;
}

/** `value` raised by `percent`, rounded up so a small fee still grows. */
export function bump(value: bigint, percent: number): bigint {
  return (value * BigInt(100 + percent) + 99n) / 100n;
}

export function bumpFees(fees: Fees, percent: number): Fees {
  const result: Fees = {};
  if (fees.maxFeePerGas !== undefined) result.maxFeePerGas = bump(fees.maxFeePerGas, percent);
  if (fees.maxPriorityFeePerGas !== undefined) {
    result.maxPriorityFeePerGas = bump(fees.maxPriorityFeePerGas, percent);
  }
  if (fees.gasPrice !== undefined) result.gasPrice = bump(fees.gasPrice, percent);
  return result;
}

/**
 * What nodes say when a nonce or a replacement collides; their wording varies
 * by client. "already known" is left out on purpose: it says the node holds
 * this very transaction, so the send was accepted, and sending again would
 * mint a second time.
 */
const RACE_PATTERN =
  /nonce too low|nonce has already been used|replacement transaction underpriced|fee too low|transaction underpriced|nonce too high/i;

export function isSendRace(error: unknown): boolean {
  if (!(error instanceof BaseError)) return false;
  return (
    error.walk((cause) => cause instanceof BaseError && RACE_PATTERN.test(cause.shortMessage)) !==
      null || RACE_PATTERN.test(error.details ?? "")
  );
}

/**
 * How long one RPC request may take. Every call of a claim is bounded by it
 * and none is retried by the transport, so the claim's worst case is a sum the
 * relayer can budget (`CLAIM_WORST_CASE_MS`); retrying belongs to the relayer,
 * which knows what is safe to repeat.
 */
export const RPC_TIMEOUT_MS = 4_000;

export function createViemRelayerClient(
  chain: ServerPovChain,
  account: PrivateKeyAccount,
): RelayerChainClient {
  const viemChain = toViemChain({ ...chain, rpcUrl: chain.serverRpcUrl });
  const publicClient = createPublicClient({
    chain: viemChain,
    transport: http(chain.serverRpcUrl, { timeout: RPC_TIMEOUT_MS, retryCount: 0 }),
  });
  // No transport-level retry on a send: a request that timed out may have
  // reached the node, and sending it again could mint twice. The relayer
  // retries only the failures that say the transaction was not accepted.
  const walletClient = createWalletClient({
    account,
    chain: viemChain,
    transport: http(chain.serverRpcUrl, { timeout: RPC_TIMEOUT_MS, retryCount: 0 }),
  });

  async function feesFor(percent: number): Promise<Fees> {
    if (percent === 0) return {};
    return bumpFees(await publicClient.estimateFeesPerGas(), percent);
  }

  async function send(request: Parameters<typeof walletClient.sendTransaction>[0]): Promise<Hex> {
    try {
      return await walletClient.sendTransaction(request);
    } catch (error) {
      throw isSendRace(error) ? new SendRaceError() : error;
    }
  }

  return {
    getBalance: (address) => publicClient.getBalance({ address }),

    async estimateMintGas(contract, wallet) {
      try {
        return await publicClient.estimateContractGas({
          address: contract,
          abi: RELAYER_ABI,
          functionName: "mint",
          args: [wallet],
          account,
        });
      } catch (error) {
        const revert =
          error instanceof BaseError
            ? error.walk((cause) => cause instanceof ContractFunctionRevertedError)
            : null;
        if (revert instanceof ContractFunctionRevertedError) {
          throw new MintRevertedError(revert.data?.errorName ?? "unknown");
        }
        throw error;
      }
    },

    async sendMint({ contract, wallet, gas, bumpPercent }) {
      return send({
        to: contract,
        data: encodeFunctionData({ abi: RELAYER_ABI, functionName: "mint", args: [wallet] }),
        gas,
        ...(await feesFor(bumpPercent)),
      } as Parameters<typeof walletClient.sendTransaction>[0]);
    },

    async getTransaction(hash) {
      try {
        const transaction = await publicClient.getTransaction({ hash });
        if (transaction.to === null) return null;
        return {
          from: transaction.from,
          nonce: transaction.nonce,
          to: transaction.to,
          input: transaction.input,
          gas: transaction.gas,
          maxFeePerGas: transaction.maxFeePerGas,
          maxPriorityFeePerGas: transaction.maxPriorityFeePerGas,
          gasPrice: transaction.gasPrice,
        };
      } catch (error) {
        if (error instanceof TransactionNotFoundError) return null;
        throw error;
      }
    },

    async getReceipt(hash) {
      try {
        const receipt = await publicClient.getTransactionReceipt({ hash });
        return {
          status: receipt.status,
          from: receipt.from,
          to: receipt.to,
          logs: receipt.logs,
        };
      } catch (error) {
        if (error instanceof TransactionReceiptNotFoundError) return null;
        throw error;
      }
    },

    async replaceTransaction(transaction, bumpPercent) {
      // A dynamic-fee transaction carries both caps and a legacy one its price;
      // viem reports `gasPrice` on both, so the caps decide which is meant.
      const fees: Fees =
        transaction.maxFeePerGas === undefined
          ? { gasPrice: transaction.gasPrice }
          : {
              maxFeePerGas: transaction.maxFeePerGas,
              maxPriorityFeePerGas: transaction.maxPriorityFeePerGas,
            };
      return send({
        to: transaction.to,
        data: transaction.input,
        gas: transaction.gas,
        nonce: transaction.nonce,
        ...bumpFees(fees, bumpPercent),
      } as Parameters<typeof walletClient.sendTransaction>[0]);
    },
  };
}
