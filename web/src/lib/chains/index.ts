import { type Chain, defineChain } from "viem";
import { base, chiliz } from "viem/chains";

/**
 * The presentation metadata every chain shares: what the claim card and the
 * chain picker show. The registry adds the wallet and deployment fields below.
 *
 * This is the one place allowed to hold a chain id. RPC overrides and contract
 * deployments come from the environment and `contracts/deployments/`; the claim
 * card only ever receives these objects as props, so it never names a chain
 * itself.
 */
export type PovChain = {
  /** EVM chain id, used to match the wallet and the selected chain. */
  id: number;
  /** Name shown to the visitor, e.g. `Base`. */
  name: string;
  /** Block explorer name, e.g. `Basescan`. */
  explorer: string;
  /** Block explorer base URL, without a trailing slash. */
  explorerUrl: string;
  /**
   * CSS colour for the chain's monogram, typically `var(--chain-…)` from the
   * theme tokens. Kept as data so the card stays chain-agnostic.
   */
  badge: string;
};

/**
 * A chain the wallet can actually use. Every field is plain data, so the whole
 * tuple can cross the server/client boundary; `toViemChain` rebuilds the viem
 * definition in the browser (viem chains carry functions and cannot be passed as
 * props).
 */
export type RegisteredChain = PovChain & {
  /** Native currency, shown by wallets and the AppKit network picker. */
  nativeCurrency: Chain["nativeCurrency"];
  /** Public RPC endpoint, safe to send to the browser. */
  rpcUrl: string;
  /**
   * Deployed ProofOfVisit address, or `null` for the design-only preview chains
   * used before a chain registry exists. The claim flow refuses a chain without
   * an address.
   */
  contractAddress: `0x${string}` | null;
};

/** Build the viem definition AppKit and wagmi receive from the plain registry data. */
export function toViemChain(chain: RegisteredChain): Chain {
  return defineChain({
    id: chain.id,
    name: chain.name,
    nativeCurrency: chain.nativeCurrency,
    rpcUrls: { default: { http: [chain.rpcUrl] } },
    blockExplorers: { default: { name: chain.explorer, url: chain.explorerUrl } },
  });
}

function previewChain(
  viemChain: Chain,
  explorer: string,
  explorerUrl: string,
  badge: string,
): RegisteredChain {
  return {
    id: viemChain.id,
    name: viemChain.name,
    explorer,
    explorerUrl,
    badge,
    nativeCurrency: viemChain.nativeCurrency,
    rpcUrl: viemChain.rpcUrls.default.http[0] ?? "",
    contractAddress: null,
  };
}

/**
 * The chains the design names (design-kit/content/*.json), used only when
 * `NEXT_PUBLIC_POV_CHAIN_IDS` is empty. A production deployment configures its
 * chains through the registry instead; these keep the page and its tests
 * complete before that environment exists.
 */
export const POV_CHAINS: readonly [RegisteredChain, ...RegisteredChain[]] = [
  previewChain(chiliz, "Chiliscan", "https://chiliscan.com", "var(--chain-chiliz)"),
  previewChain(base, "Basescan", "https://basescan.org", "var(--chain-base)"),
];

/** The chain the card starts on, matching the kit's example copy. */
export const DEFAULT_POV_CHAIN_ID = 8453;

/** The first chain that is not `selectedId`, for the "claim elsewhere" action. */
export function otherChainOf(
  chains: readonly [PovChain, ...PovChain[]],
  selectedId: number,
): PovChain | undefined {
  return chains.find((chain) => chain.id !== selectedId);
}

/**
 * Join the offered chain names as the locale lists alternatives ("A", "A or B",
 * "A, B or C"), so no component hard-codes a separator or an "or".
 */
export function formatChainNames(chains: readonly PovChain[], locale: string): string {
  return new Intl.ListFormat(locale, { style: "long", type: "disjunction" }).format(
    chains.map((chain) => chain.name),
  );
}
