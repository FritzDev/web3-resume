import { type Address, verifyTypedData } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { ServerPovChain } from "@/lib/chains/registry";
import { MemoryAbuseStore } from "@/lib/store";
import type { PovChainClient } from "./chain-client";
import type { PovDeps } from "./handlers";
import { ClaimMintError, type ClaimMinter, type MintTracker, type MintTxState } from "./minter";
import { type ClaimTypedData, claimTypedData, nonceToBytes32 } from "./typed-data";

/**
 * Fixtures for the claim API's tests. Chain ids and addresses are obviously
 * fake, accounts are freshly generated, and nothing here touches a network.
 */

export const CHAIN_ID = 31001;
export const OTHER_CHAIN_ID = 31002;
export const PREVIEW_CHAIN_ID = 31003;
export const CONTRACT = "0x00000000000000000000000000000000000a11ce" as Address;
export const OTHER_CONTRACT = "0x00000000000000000000000000000000000b0b00" as Address;
export const TX_HASH = `0x${"ab".repeat(32)}` as const;
/** The hash a stuck transaction is replaced under in the tracker's fake. */
export const REPLACEMENT_HASH = `0x${"cd".repeat(32)}` as const;
export const TEST_IP = "203.0.113.7";
/** The clock every test starts from: a fixed instant, mid-hour and mid-day. */
export const START_MS = Date.UTC(2030, 0, 1, 12, 30, 0);

export function fakeChain(id: number, contractAddress: Address | null): ServerPovChain {
  return {
    id,
    name: `Test chain ${id}`,
    explorer: "Testscan",
    explorerUrl: "https://scan.test",
    badge: "var(--color-accent)",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrl: "https://rpc.test",
    contractAddress,
    serverRpcUrl: "https://rpc.test",
  };
}

export function testAccount() {
  return privateKeyToAccount(generatePrivateKey());
}

/**
 * A chain client whose signature check is viem's own ECDSA verification. Like
 * viem's public client, it answers `false` — never throws — for a signature that
 * cannot be recovered at all.
 */
export function ecdsaChainClient(balance: () => bigint = () => 0n): PovChainClient {
  return {
    verifyClaim: async ({ wallet, signature, typedData }) => {
      try {
        return await verifyTypedData({ address: wallet, signature, ...typedData });
      } catch {
        return false;
      }
    },
    balanceOf: async () => balance(),
  };
}

export type TestHarness = {
  deps: PovDeps;
  store: MemoryAbuseStore;
  minted: Array<{ chainId: number; wallet: Address }>;
  /** Moves the clock forward. */
  advance(seconds: number): void;
  nowSeconds(): number;
  turnstileCalls: Array<{ token: string; ip: string | null }>;
  /** What the next Turnstile check answers. */
  setHuman(human: boolean): void;
  /** What the chain reports as the wallet's balance. */
  setBalance(balance: bigint): void;
  /** Replaces the minter's behaviour. */
  setMint(mint: ClaimMinter["mint"]): void;
  /** What the chain reports for a transaction hash; unset hashes are `unknown`. */
  setTxState(hash: string, state: MintTxState): void;
  /** Replaces what `speedUp` does. */
  setSpeedUp(speedUp: MintTracker["speedUp"]): void;
  /** The hashes `speedUp` was asked to replace. */
  sped: string[];
};

export function createHarness(): TestHarness {
  let nowMs = START_MS;
  let human = true;
  let balance = 0n;
  const minted: TestHarness["minted"] = [];
  const turnstileCalls: TestHarness["turnstileCalls"] = [];
  let mint: ClaimMinter["mint"] = async (request) => {
    minted.push(request);
    return { txHash: TX_HASH };
  };
  const store = new MemoryAbuseStore({ now: () => nowMs });
  const txStates = new Map<string, MintTxState>();
  const sped: string[] = [];
  let speedUp: MintTracker["speedUp"] = async (_chainId, hash) => {
    sped.push(hash);
    return REPLACEMENT_HASH;
  };

  return {
    store,
    minted,
    turnstileCalls,
    advance: (seconds) => {
      nowMs += seconds * 1000;
    },
    nowSeconds: () => Math.floor(nowMs / 1000),
    setHuman: (value) => {
      human = value;
    },
    setBalance: (value) => {
      balance = value;
    },
    setMint: (value) => {
      mint = value;
    },
    setTxState: (hash, state) => {
      txStates.set(hash.toLowerCase(), state);
    },
    setSpeedUp: (value) => {
      speedUp = value;
    },
    sped,
    deps: {
      chains: () => [
        fakeChain(CHAIN_ID, CONTRACT),
        fakeChain(OTHER_CHAIN_ID, OTHER_CONTRACT),
        fakeChain(PREVIEW_CHAIN_ID, null),
      ],
      store,
      chainClient: () => ecdsaChainClient(() => balance),
      turnstile: async (token, ip) => {
        turnstileCalls.push({ token, ip });
        return human;
      },
      minter: { mint: (request) => mint(request) },
      tracker: {
        inspect: async (_chainId, hash) => txStates.get(hash.toLowerCase()) ?? { state: "unknown" },
        speedUp: (chainId, hash) => speedUp(chainId, hash),
      },
      now: () => nowMs,
    },
  };
}

export function getStatus(
  chainId: number | string,
  txHash: string,
  headers: Record<string, string> = {},
): Request {
  const query = new URLSearchParams({ chainId: String(chainId), txHash });
  return new Request(`http://localhost/api/pov/status?${query}`, {
    headers: { "x-real-ip": TEST_IP, ...headers },
  });
}

export function post(
  path: "nonce" | "claim",
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`http://localhost/api/pov/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": TEST_IP, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** A signed claim for `wallet`, with whatever domain the test wants to tamper with. */
export async function signedClaim(
  harness: TestHarness,
  options: {
    account?: ReturnType<typeof testAccount>;
    /** Who the message names as the wallet; defaults to the signer. */
    wallet?: Address;
    domain?: { chainId?: number; contract?: Address };
    /** Seconds the signed deadline lies ahead of the clock. */
    deadlineIn?: number;
  } = {},
) {
  const account = options.account ?? testAccount();
  const issued = await harness.store.issueNonce(600);
  const nonce = nonceToBytes32(issued.nonce);
  const deadline = harness.nowSeconds() + (options.deadlineIn ?? 600);
  const message: ClaimTypedData = claimTypedData({
    chainId: options.domain?.chainId ?? CHAIN_ID,
    contract: options.domain?.contract ?? CONTRACT,
    wallet: options.wallet ?? account.address,
    nonce,
    deadline,
  });
  const signature = await account.signTypedData(message);
  return {
    account,
    nonce,
    deadline,
    signature,
    /** The request body a browser would send for this claim. */
    body: { address: account.address, chainId: CHAIN_ID, nonce, deadline, signature },
  };
}

export { ClaimMintError };
