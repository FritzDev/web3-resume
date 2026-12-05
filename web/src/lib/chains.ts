/**
 * Presentation metadata for the chains the Proof of Visit section offers.
 *
 * This is the one place allowed to hold a chain id. RPC endpoints and contract
 * addresses come later, from the environment and `contracts/deployments/`;
 * the claim card only ever receives these objects as props, so it never names a
 * chain itself. Adding a chain is an entry here (and in the deployment config),
 * never a change to a component.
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
 * The chains the design names (design-kit/content/*.json). The claim flow and
 * the testnet registry land with milestone M5; until then these two only feed
 * the presentational claim card.
 */
export const POV_CHAINS: readonly [PovChain, ...PovChain[]] = [
  {
    id: 88888,
    name: "Chiliz Chain",
    explorer: "Chiliscan",
    explorerUrl: "https://chiliscan.com",
    badge: "var(--chain-chiliz)",
  },
  {
    id: 8453,
    name: "Base",
    explorer: "Basescan",
    explorerUrl: "https://basescan.org",
    badge: "var(--chain-base)",
  },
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
