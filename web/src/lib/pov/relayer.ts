import {
  type Address,
  formatUnits,
  type Hex,
  isAddressEqual,
  type PrivateKeyAccount,
  parseEventLogs,
  parseUnits,
  zeroAddress,
} from "viem";
import type { ServerPovChain } from "@/lib/chains/registry";
import type { AbuseStore } from "@/lib/store";
import { ClaimMintError, type ClaimMinter, type MintTracker, type MintTxState } from "./minter";
import {
  createViemRelayerClient,
  MintRevertedError,
  RELAYER_ABI,
  type RelayerChainClient,
  SendRaceError,
} from "./relayer-client";

/**
 * The relayer: the server-only wallet that holds the minter role and pays the
 * gas. It implements the two halves the routes use, `ClaimMinter` (send a
 * mint) and `MintTracker` (read it back, replace it when stuck).
 *
 * Nothing here names a chain, an id or an address: the chains come from the
 * registry on every call, and the key is handed in by the caller, which reads
 * it from the environment. The key never appears in a log line, an error
 * message or a return value; this module only ever logs error class names, as
 * RPC errors carry endpoint URLs and an endpoint URL can carry a provider key.
 */

/** The send queue's lock: only its holder reads the account nonce and sends. */
const SEND_LOCK_TTL_SECONDS = 30;
/** How long a mint waits its turn behind other mints on the chain. */
const LOCK_WAIT_MS = 15_000;
const LOCK_POLL_MS = 100;
/** Sends and simulations tried per mint: the first plus two retries. */
export const MAX_SEND_ATTEMPTS = 3;
const RETRY_BACKOFF_MS = 250;
/** The estimate plus a fifth: a mint's gas shifts a little with the day's counter. */
const GAS_BUFFER_PERCENT = 20;
/** Fee increase per retry after a collision, and for a replacement of a stuck transaction. */
export const FEE_BUMP_PERCENT = 25;
/** One alert per chain per hour, however many claims bounce off the same balance. */
const ALERT_INTERVAL_SECONDS = 3600;

export type Relayer = ClaimMinter & MintTracker & { readonly address: Address };

export type RelayerOptions = {
  account: PrivateKeyAccount;
  /** The registry, with server RPC overrides. */
  chains: () => readonly ServerPovChain[];
  store: Pick<AbuseStore, "acquireLock" | "releaseLock" | "consumeQuota">;
  /** Native-currency units ("0.05"): the balance under which claims are refused. */
  minBalance: string;
  alert: (message: string) => Promise<void>;
  /** Replaces the viem client, for tests that stand in for a chain. */
  clientFor?: (chain: ServerPovChain, account: PrivateKeyAccount) => RelayerChainClient;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
};

/** Class name only, never the message: see the module note. */
function logFailure(step: string, error: unknown): void {
  const name = error instanceof Error ? error.name : "UnknownError";
  console.error(`[relayer] ${step} failed: ${name}`);
}

export function createRelayer(options: RelayerOptions): Relayer {
  const { account, store } = options;
  const sleep =
    options.sleep ?? ((milliseconds) => new Promise((r) => setTimeout(r, milliseconds)));
  const now = options.now ?? Date.now;
  const clientFor = options.clientFor ?? createViemRelayerClient;
  const clients = new Map<string, RelayerChainClient>();

  function chainWithContract(chainId: number) {
    const chain = options.chains().find((candidate) => candidate.id === chainId);
    if (chain === undefined || chain.contractAddress === null) {
      throw new ClaimMintError("error", "The chain is not served");
    }
    return { chain, contract: chain.contractAddress };
  }

  function clientOf(chain: ServerPovChain): RelayerChainClient {
    const key = `${chain.id}:${chain.serverRpcUrl}`;
    let client = clients.get(key);
    if (client === undefined) {
      client = clientFor(chain, account);
      clients.set(key, client);
    }
    return client;
  }

  /** `true` while the relayer can pay for claims on the chain; alerts when it cannot. */
  async function hasEnoughBalance(chain: ServerPovChain, client: RelayerChainClient) {
    const threshold = parseUnits(options.minBalance, chain.nativeCurrency.decimals);
    const balance = await client.getBalance(account.address);
    if (balance >= threshold) {
      return true;
    }
    console.error(`[relayer] balance below the threshold on chain ${chain.id}`);
    await alertLowBalance(chain, balance, threshold);
    return false;
  }

  async function alertLowBalance(chain: ServerPovChain, balance: bigint, threshold: bigint) {
    try {
      const turn = await store.consumeQuota(`relayer-alert:${chain.id}`, 1, ALERT_INTERVAL_SECONDS);
      if (!turn.allowed) return;
      const { decimals, symbol } = chain.nativeCurrency;
      await options.alert(
        `Relayer ${account.address} is low on ${chain.name} (chain ${chain.id}): ` +
          `${formatUnits(balance, decimals)} ${symbol}, under the ${formatUnits(threshold, decimals)} ` +
          `${symbol} threshold. New claims on this chain are refused until it is topped up.`,
      );
    } catch (error) {
      // An alert that cannot be sent must not change the answer to the claim.
      logFailure("alert", error);
    }
  }

  /** Waits for the chain's send lock, polling; `null` when the queue stays busy. */
  async function acquireSendLock(chainId: number) {
    const giveUpAt = now() + LOCK_WAIT_MS;
    for (;;) {
      const lock = await store.acquireLock(`relayer:send:${chainId}`, SEND_LOCK_TTL_SECONDS);
      if (lock !== null) return lock;
      if (now() >= giveUpAt) return null;
      await sleep(LOCK_POLL_MS);
    }
  }

  /**
   * Simulates, then sends, while holding the chain's lock. A collision on the
   * nonce or a too-low replacement is retried (the nonce is read again, the
   * fee raised); a simulated revert ends the mint with the contract's reason;
   * any other failure ends it as a plain `error` without a retry, because a
   * request that timed out may have been accepted and sending it again could
   * mint twice.
   */
  async function sendUnderLock(
    client: RelayerChainClient,
    contract: Address,
    wallet: Address,
  ): Promise<Hex> {
    const deadline = now() + SEND_LOCK_TTL_SECONDS * 1000 - 5000;
    for (let attempt = 0; ; attempt++) {
      const retryable = attempt < MAX_SEND_ATTEMPTS - 1 && now() < deadline;
      let gas: bigint;
      try {
        gas = await client.estimateMintGas(contract, wallet);
      } catch (error) {
        if (error instanceof MintRevertedError) {
          throw revertToClaimError(error);
        }
        // Nothing was sent yet, so asking again is safe.
        if (retryable) {
          await sleep(RETRY_BACKOFF_MS * (attempt + 1));
          continue;
        }
        logFailure("estimate", error);
        throw new ClaimMintError("error", "The mint could not be estimated");
      }

      try {
        return await client.sendMint({
          contract,
          wallet,
          gas: (gas * BigInt(100 + GAS_BUFFER_PERCENT)) / 100n,
          bumpPercent: attempt * FEE_BUMP_PERCENT,
        });
      } catch (error) {
        if (error instanceof SendRaceError && retryable) {
          await sleep(RETRY_BACKOFF_MS * (attempt + 1));
          continue;
        }
        logFailure("send", error);
        throw new ClaimMintError("error", "The mint could not be sent");
      }
    }
  }

  return {
    address: account.address,

    async mint({ chainId, wallet }) {
      const { chain, contract } = chainWithContract(chainId);
      const client = clientOf(chain);

      try {
        if (!(await hasEnoughBalance(chain, client))) {
          throw new ClaimMintError("error", "The relayer balance is below the threshold");
        }
      } catch (error) {
        if (error instanceof ClaimMintError) throw error;
        logFailure("balance", error);
        throw new ClaimMintError("error", "The relayer balance could not be read");
      }

      const lock = await acquireSendLock(chainId);
      if (lock === null) {
        throw new ClaimMintError("error", "The send queue is busy");
      }
      try {
        const txHash = await sendUnderLock(client, contract, wallet);
        console.info(`[relayer] sent mint on chain ${chainId}: ${txHash}`);
        return { txHash };
      } finally {
        // A release that fails leaves the lock to its TTL, which is short.
        await store.releaseLock(lock).catch((error: unknown) => logFailure("unlock", error));
      }
    },

    async inspect(chainId, txHash): Promise<MintTxState> {
      const { chain, contract } = chainWithContract(chainId);
      const client = clientOf(chain);

      const receipt = await client.getReceipt(txHash);
      if (receipt === null) {
        return (await client.getTransaction(txHash)) === null
          ? { state: "unknown" }
          : { state: "pending" };
      }

      // Only a transaction the relayer sent to the contract is the status
      // endpoint's to describe: anyone can ask about any hash.
      if (
        !isAddressEqual(receipt.from, account.address) ||
        receipt.to === null ||
        !isAddressEqual(receipt.to, contract)
      ) {
        return { state: "foreign" };
      }
      if (receipt.status === "reverted") {
        return { state: "reverted" };
      }

      const minted = parseEventLogs({
        abi: RELAYER_ABI,
        eventName: "Transfer",
        logs: [...receipt.logs],
        strict: false,
      }).find(
        (log) =>
          isAddressEqual(log.address, contract) &&
          log.args.from !== undefined &&
          isAddressEqual(log.args.from, zeroAddress) &&
          log.args.tokenId !== undefined,
      );
      return minted?.args.tokenId === undefined
        ? { state: "foreign" }
        : { state: "confirmed", tokenId: minted.args.tokenId };
    },

    async speedUp(chainId, txHash) {
      const { chain } = chainWithContract(chainId);
      const client = clientOf(chain);
      const transaction = await client.getTransaction(txHash);
      if (transaction === null) {
        throw new Error("The transaction to replace is not in the pool");
      }
      const replacement = await client.replaceTransaction(transaction, FEE_BUMP_PERCENT);
      console.info(`[relayer] replaced a stuck mint on chain ${chainId}: ${replacement}`);
      return replacement;
    },
  };
}

function revertToClaimError(error: MintRevertedError): ClaimMintError {
  switch (error.reason) {
    case "AlreadyClaimed":
      return new ClaimMintError("already_claimed", "The wallet already holds a token");
    case "DailyCapExceeded":
      return new ClaimMintError("daily_limit", "The contract's daily cap is reached");
    default:
      // Role missing, zero recipient, anything unforeseen: the visitor can do
      // nothing about it, and the operator reads it in the log.
      console.error(`[relayer] mint reverted on simulation: ${error.reason}`);
      return new ClaimMintError("error", "The mint reverted");
  }
}
