import {
  type Address,
  createPublicClient,
  type Hex,
  http,
  type PublicClient,
  parseAbi,
} from "viem";
import { toViemChain } from "@/lib/chains";
import type { ServerPovChain } from "@/lib/chains/registry";
import { RPC_TIMEOUT_MS } from "./relayer-client";
import type { ClaimTypedData } from "./typed-data";

/**
 * The two on-chain reads of a claim, behind an interface so the route's tests
 * can stand in for a chain. The real implementation uses a viem **public
 * client**: its `verifyTypedData` verifies a plain wallet's ECDSA signature and,
 * through the chain, a smart-contract wallet's (ERC-1271, and ERC-6492 for one
 * not yet deployed).
 */
export interface PovChainClient {
  /**
   * Whether `signature` is `wallet`'s signature of the typed data. Rejects when
   * the chain cannot be reached, so a `false` always means "checked and wrong".
   */
  verifyClaim(parameters: {
    wallet: Address;
    signature: Hex;
    typedData: ClaimTypedData;
  }): Promise<boolean>;
  /** The wallet's token balance of the Proof of Visit contract. */
  balanceOf(contract: Address, wallet: Address): Promise<bigint>;
}

/**
 * The most RPC requests the claim makes before it reaches the relayer: the
 * typed-data check, the chain id that vouches for a `false`, and the balance.
 * Each is bounded by `RPC_TIMEOUT_MS` and not retried, so the claim's time
 * budget is a sum a test can check against the route's `maxDuration`.
 */
export const CLAIM_CHAIN_READS = 3;

const BALANCE_OF_ABI = parseAbi(["function balanceOf(address owner) view returns (uint256)"]);

type ReadClient = Pick<PublicClient, "verifyTypedData" | "readContract" | "getChainId">;

export function createViemChainClient(
  chain: ServerPovChain,
  client: ReadClient = createPublicClient({
    chain: toViemChain({ ...chain, rpcUrl: chain.serverRpcUrl }),
    transport: http(chain.serverRpcUrl, { timeout: RPC_TIMEOUT_MS, retryCount: 0 }),
  }),
): PovChainClient {
  return {
    async verifyClaim({ wallet, signature, typedData }) {
      const valid = await client.verifyTypedData({
        address: wallet,
        signature,
        domain: typedData.domain,
        types: typedData.types,
        primaryType: typedData.primaryType,
        message: typedData.message,
      });
      if (!valid) {
        // viem answers `false` for a smart-contract wallet's signature when the RPC call
        // that would vouch for it fails (timeout, 5xx), exactly as for a bad signature.
        // Make the endpoint answer before trusting the `false`: a transport error
        // propagates and the route maps it to a retryable 502. A signature that
        // recovers locally (an EOA's) never reaches this call.
        await client.getChainId();
      }
      return valid;
    },
    balanceOf(contract, wallet) {
      return client.readContract({
        address: contract,
        abi: BALANCE_OF_ABI,
        functionName: "balanceOf",
        args: [wallet],
      });
    },
  };
}

const clients = new Map<string, PovChainClient>();

/** One client per chain and RPC endpoint, kept for the life of the server instance. */
export function getPovChainClient(chain: ServerPovChain): PovChainClient {
  const key = `${chain.id}:${chain.serverRpcUrl}`;
  let client = clients.get(key);
  if (client === undefined) {
    client = createViemChainClient(chain);
    clients.set(key, client);
  }
  return client;
}
